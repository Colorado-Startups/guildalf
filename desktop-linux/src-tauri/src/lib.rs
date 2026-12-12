//! Guildalf Desktop: Apache-2.0 open-source Tauri 2 shell for Linux.
//! Thin typed Rust OS bridge for Keyring secrets, Cloudflare PKCE + API token fallback,
//! GitHub Device Flow, SHA-256 digest-pinned Wax Seal approvals, and file-dialog exports.

mod cloudflare;
mod github;
mod oauth;

use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    sync::{
        Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    time::Duration,
};
use tauri::{AppHandle, Manager, State, WindowEvent, menu::{Menu, MenuItem}, tray::TrayIconBuilder};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::oneshot;

const SERVICE: &str = "org.coloradostartups.guildalf";
const SECRETS: [&str; 6] = [
    "cf-worker-url",
    "gh-repo-url",
    "webhook-hmac-secret",
    "events-hmac-secret",
    "session-secret",
    "cf-api-token",
];
// Credential material stays inside Rust/Keyring; only non-credential URL config crosses IPC.
const IPC_READABLE_SECRETS: [&str; 2] = ["cf-worker-url", "gh-repo-url"];

pub fn validate_secret_name(name: &str) -> Result<&str, String> {
    if SECRETS.contains(&name) { Ok(name) } else { Err(format!("{name} is not a Guildalf Desktop secret")) }
}

pub fn validate_ipc_readable_secret(name: &str) -> Result<&str, String> {
    validate_secret_name(name)?;
    if IPC_READABLE_SECRETS.contains(&name) { Ok(name) } else { Err(format!("{name} is write-only from IPC and stays in OS Keyring")) }
}

pub(crate) fn entry(name: &str) -> Result<keyring::Entry, String> {
    validate_secret_name(name)?;
    keyring::Entry::new(SERVICE, name).map_err(|e| e.to_string())
}

async fn read_keyring_optional(name: &'static str) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || match entry(name)?.get_password() {
        Ok(v) if !v.trim().is_empty() => Ok(Some(v)),
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }).await.map_err(|e| e.to_string())?
}

async fn write_keyring_secret(name: &'static str, value: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || entry(name)?.set_password(&value).map_err(|e| e.to_string()))
        .await.map_err(|e| e.to_string())?
}

pub struct AppState {
    pub cf_token: Mutex<Option<oauth::Token>>,
    pub cf_cancel: Mutex<Option<oneshot::Sender<()>>>,
    pub cf_gen: AtomicU64,
    pub gh_token: Mutex<Option<String>>,
    pub next_id: AtomicU64,
    pub has_tray: AtomicBool,
    pub pending_approve: Mutex<HashMap<String, oneshot::Sender<bool>>>,
    pub pending_payload: Mutex<HashMap<String, String>>,
    pub pending_digest: Mutex<HashMap<String, String>>,
    pub http: reqwest::Client,
}

impl Default for AppState {
    fn default() -> Self {
        let http = reqwest::Client::builder().timeout(Duration::from_secs(30)).build().expect("HTTP client init failed");
        Self {
            cf_token: Mutex::new(None), cf_cancel: Mutex::new(None), cf_gen: AtomicU64::new(0),
            gh_token: Mutex::new(None), next_id: AtomicU64::new(0), has_tray: AtomicBool::new(false),
            pending_approve: Mutex::new(HashMap::new()),
            pending_payload: Mutex::new(HashMap::new()), pending_digest: Mutex::new(HashMap::new()), http,
        }
    }
}

/// Computes lowercase hex SHA-256 of plain-text Wax Seal approval payloads.
pub fn digest_payload(payload: &str) -> String {
    let mut out = String::with_capacity(64);
    for b in Sha256::digest(payload.as_bytes()) {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub fn validate_save_name(name: &str) -> Result<String, String> {
    let valid_ext = name.ends_with(".zip") || name.ends_with(".json") || name.ends_with(".yml") || name.ends_with(".yaml");
    if !valid_ext || name.is_empty() || name.starts_with('.') || name.contains('/') || name.contains('\\') || name.contains("..") || name.chars().any(|c| c.is_control()) {
        return Err(format!("Unsupported download filename: {name}"));
    }
    Ok(name.to_owned())
}

#[tauri::command]
async fn secret_get(name: String) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        validate_ipc_readable_secret(&name)?;
        match entry(&name)?.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn secret_has(name: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || match entry(&name)?.get_password() {
        Ok(_) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(e) => Err(e.to_string()),
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn secret_set(name: String, value: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || entry(&name)?.set_password(&value).map_err(|e| e.to_string()))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn secret_delete(name: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || match entry(&name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }).await.map_err(|e| e.to_string())?
}

#[derive(serde::Serialize)]
pub struct ApprovalEnvelope {
    pub payload: String,
    pub digest_sha256: String,
}

fn read_pending_approval(state: &AppState, label: &str) -> Result<ApprovalEnvelope, String> {
    if !label.starts_with("approve-") {
        return Err(String::from("Only Wax Seal approval windows may read approval payloads"));
    }
    let payload = state.pending_payload.lock().unwrap().get(label).cloned()
        .ok_or_else(|| format!("No pending approval exists for {label}"))?;
    let digest_sha256 = state.pending_digest.lock().unwrap().get(label).cloned()
        .ok_or_else(|| format!("No pending approval digest exists for {label}"))?;
    Ok(ApprovalEnvelope { payload, digest_sha256 })
}

fn resolve_pending_approval(state: &AppState, label: &str, approved: bool, digest_sha256: Option<String>) -> Result<bool, String> {
    if !label.starts_with("approve-") {
        return Err(String::from("Only Wax Seal approval windows may answer approvals"));
    }
    let expected = state.pending_digest.lock().unwrap().remove(label);
    let payload = state.pending_payload.lock().unwrap().remove(label);
    let tx = state.pending_approve.lock().unwrap().remove(label);
    let (Some(exp), Some(_), Some(sender)) = (expected, payload, tx) else {
        return Err(format!("No pending approval exists for {label}"));
    };
    let verified = matches!((approved, digest_sha256), (true, Some(got)) if exp == got);
    let _ = sender.send(verified);
    Ok(verified)
}

fn cleanup_pending_approval(state: &AppState, label: &str) {
    state.pending_payload.lock().unwrap().remove(label);
    state.pending_digest.lock().unwrap().remove(label);
    state.pending_approve.lock().unwrap().remove(label);
}

#[tauri::command]
fn approve_ready(window: tauri::Window, state: State<'_, AppState>) -> Result<ApprovalEnvelope, String> {
    read_pending_approval(&state, window.label())
}

#[tauri::command]
fn approve_answer(
    window: tauri::Window,
    approved: bool,
    digest_sha256: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let label = window.label().to_owned();
    let res = resolve_pending_approval(&state, &label, approved, digest_sha256).map(|_| ());
    if label.starts_with("approve-") {
        let _ = window.close();
    }
    res
}

async fn request_wax_seal(app: &AppHandle, state: &AppState, title: &str, modal_payload: String) -> Result<bool, String> {
    let digest = digest_payload(&modal_payload);
    let label = format!("approve-{}", state.next_id.fetch_add(1, Ordering::Relaxed));
    let (tx, rx) = oneshot::channel();
    state.pending_payload.lock().unwrap().insert(label.clone(), modal_payload);
    state.pending_digest.lock().unwrap().insert(label.clone(), digest);
    state.pending_approve.lock().unwrap().insert(label.clone(), tx);

    let win = match tauri::WebviewWindowBuilder::new(app, &label, tauri::WebviewUrl::App("approve.html".into()))
        .title(title).inner_size(520.0, 440.0).resizable(false).build()
    {
        Ok(win) => win,
        Err(e) => {
            cleanup_pending_approval(state, &label);
            return Err(e.to_string());
        }
    };
    let _ = win.set_focus();

    let approved = match tokio::time::timeout(Duration::from_secs(300), rx).await {
        Ok(Ok(val)) => val,
        Ok(Err(_)) => false,
        Err(_) => {
            let _ = win.close();
            false
        }
    };
    cleanup_pending_approval(state, &label);
    Ok(approved)
}

async fn resolve_cf_bearers(state: &AppState) -> Result<(String, Option<String>), String> {
    let pkce = state.cf_token.lock().unwrap().as_ref().and_then(|tok| tok.bearer().ok().map(ToOwned::to_owned));
    let api_token = read_keyring_optional("cf-api-token").await?;
    match (pkce, api_token) {
        (Some(primary), fallback) => Ok((primary, fallback)),
        (None, Some(token)) => Ok((token, None)),
        (None, None) => Err(String::from("Connect Cloudflare or save a Cloudflare API token first")),
    }
}

async fn run_with_cf_fallback_base<'a, T, F, Fut>(
    http: &'a reqwest::Client, base: &'a str, primary: &'a str, fallback: Option<&'a str>, op: F,
) -> Result<T, cloudflare::DeployError>
where
    F: Fn(cloudflare::Client<'a>) -> Fut,
    Fut: std::future::Future<Output = Result<T, cloudflare::DeployError>>,
{
    match op(cloudflare::Client { http, base, bearer: primary }).await {
        Err(cloudflare::DeployError::NoAccess) if fallback.is_some() => {
            op(cloudflare::Client { http, base, bearer: fallback.unwrap() }).await
        }
        res => res,
    }
}

async fn run_with_cf_fallback<'a, T, F, Fut>(
    http: &'a reqwest::Client, primary: &'a str, fallback: Option<&'a str>, op: F,
) -> Result<T, cloudflare::DeployError>
where
    F: Fn(cloudflare::Client<'a>) -> Fut,
    Fut: std::future::Future<Output = Result<T, cloudflare::DeployError>>,
{
    run_with_cf_fallback_base(http, cloudflare::API, primary, fallback, op).await
}

#[tauri::command]
async fn cf_connect(app: AppHandle, state: State<'_, AppState>) -> Result<bool, oauth::ConnectError> {
    if let Some(prev) = state.cf_cancel.lock().unwrap().take() { let _ = prev.send(()); }
    let session_gen = state.cf_gen.fetch_add(1, Ordering::SeqCst).wrapping_add(1);
    let (cancel_tx, cancel_rx) = oneshot::channel();
    *state.cf_cancel.lock().unwrap() = Some(cancel_tx);
    let token = oauth::run_loopback_pkce(
        &state.http, oauth::resolved_client_id(), oauth::AUTHORIZE_URL, oauth::TOKEN_URL,
        |url| app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string()), cancel_rx,
    ).await?;
    if state.cf_gen.load(Ordering::SeqCst) != session_gen { return Err(oauth::ConnectError::Cancelled); }
    *state.cf_token.lock().unwrap() = Some(token);
    Ok(true)
}

#[tauri::command]
fn cf_disconnect(state: State<'_, AppState>) {
    state.cf_gen.fetch_add(1, Ordering::SeqCst);
    if let Some(tx) = state.cf_cancel.lock().unwrap().take() { let _ = tx.send(()); }
    *state.cf_token.lock().unwrap() = None;
}

#[tauri::command]
async fn cf_accounts(state: State<'_, AppState>) -> Result<Vec<cloudflare::Account>, String> {
    let (primary, fallback) = resolve_cf_bearers(&state).await?;
    run_with_cf_fallback(&state.http, &primary, fallback.as_deref(), |c| async move { c.list_accounts().await })
        .await.map_err(|e| e.to_string())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployGuildRequest {
    pub account_id: String,
    pub script_name: String,
    pub d1_name: Option<String>,
    pub d1_database_id: Option<String>,
    pub r2_bucket: Option<String>,
    pub community_name: String,
    pub worker_js: Option<String>,
    pub summary_text: String,
    pub allow_overwrite: Option<bool>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployGuildResult {
    pub worker_url: String,
    pub d1_database_id: String,
    pub r2_bucket: Option<String>,
    pub secrets_synced: Vec<String>,
}

struct ValidatedDeployInputs {
    account_id: String,
    script_name: String,
    d1_name: String,
    d1_database_id: Option<String>,
    r2_bucket: Option<String>,
    community_name: String,
    worker_js: String,
    summary_text: String,
    allow_overwrite: bool,
}

fn validate_deploy_request(req: DeployGuildRequest) -> Result<ValidatedDeployInputs, String> {
    let account_id = cloudflare::validate_account_id(&req.account_id).map_err(|e| e.to_string())?.to_owned();
    let script_name = cloudflare::validate_script_name(&req.script_name).map_err(|e| e.to_string())?;
    let d1_database_id = req.d1_database_id.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(ToOwned::to_owned);
    let d1_name = match req.d1_name.as_deref() {
        Some(raw) => cloudflare::validate_d1_name(raw).map_err(|e| e.to_string())?,
        None => String::from("guildalf-db"),
    };
    let r2_bucket = match req.r2_bucket.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => Some(cloudflare::validate_r2_bucket_name(raw).map_err(|e| e.to_string())?),
        None => None,
    };
    let community_name = req.community_name.trim().to_owned();
    if community_name.is_empty() {
        return Err(String::from("community_name cannot be empty"));
    }
    let worker_js = match req.worker_js {
        Some(js) => {
            if js.trim().is_empty() {
                return Err(String::from("worker_js cannot be empty when provided"));
            }
            js
        }
        None => cloudflare::build_starter_guildalf_worker_js(&script_name, &community_name),
    };
    Ok(ValidatedDeployInputs {
        account_id, script_name, d1_name, d1_database_id, r2_bucket, community_name, worker_js,
        summary_text: req.summary_text.trim().to_owned(),
        allow_overwrite: req.allow_overwrite.unwrap_or(false),
    })
}

#[tauri::command]
async fn cf_deploy_guildalf(app: AppHandle, req: DeployGuildRequest, state: State<'_, AppState>) -> Result<DeployGuildResult, String> {
    let inputs = validate_deploy_request(req)?;
    let (primary, fallback) = resolve_cf_bearers(&state).await?;
    let fb = fallback.as_deref();
    let acct = &inputs.account_id;
    let script = &inputs.script_name;

    let exists = run_with_cf_fallback(&state.http, &primary, fb, |c| async move {
        c.script_exists(acct, script).await
    }).await.map_err(|e| e.to_string())?;

    if exists && !inputs.allow_overwrite {
        return Err(format!("Worker '{}' already exists on this Cloudflare account. Check Replace existing live Worker or pick a new name.", inputs.script_name));
    }

    let d1_label = inputs.d1_database_id.as_deref().unwrap_or(&inputs.d1_name);
    let r2_label = inputs.r2_bucket.as_deref().unwrap_or("none (cardless $0 Free Tier)");
    let modal_payload = format!(
        "Deploy Guildalf Worker: {}\nAccount: {}\nD1 Database: {d1_label}\nOptional R2 Bucket: {r2_label}\nOverwrite existing: {}\n\n{}",
        inputs.script_name, inputs.account_id, if exists { "yes" } else { "no" }, inputs.summary_text
    );
    if !request_wax_seal(&app, &state, "Wax Seal: Approve Guildalf Cloudflare Deploy", modal_payload).await? {
        return Err(String::from("Deploy approval cancelled"));
    }
    if !inputs.allow_overwrite {
        let post_exists = run_with_cf_fallback(&state.http, &primary, fb, |c| async move {
            c.script_exists(acct, script).await
        }).await.map_err(|e| e.to_string())?;
        if post_exists {
            return Err(format!("Worker '{}' was created while Wax Seal was open. Pick a new name or allow overwrite.", inputs.script_name));
        }
    }

    let d1_id = match inputs.d1_database_id {
        Some(existing) => existing,
        None => {
            let db_name = &inputs.d1_name;
            run_with_cf_fallback(&state.http, &primary, fb, |c| async move {
                c.create_d1_database(acct, db_name).await
            }).await.map_err(|e| match e {
                cloudflare::DeployError::NoAccess => String::from("Cloudflare OAuth token lacks D1 permission (HTTP 403). Save a scoped Cloudflare API Token (cf-api-token) in OS Keyring or enter an existing D1 database ID."),
                other => other.to_string(),
            })?.uuid
        }
    };

    let r2_ref = inputs.r2_bucket.as_deref();
    let r2_name = run_with_cf_fallback(&state.http, &primary, fb, |c| async move {
        c.ensure_optional_r2_bucket(acct, r2_ref).await
    }).await.map_err(|e| e.to_string())?;

    let worker_js = &inputs.worker_js;
    let d1_ref = &d1_id;
    let r2_opt = r2_name.as_deref();
    let comm_name = &inputs.community_name;
    let allow_overwrite = inputs.allow_overwrite;
    let worker_url = run_with_cf_fallback(&state.http, &primary, fb, |c| async move {
        c.deploy_guildalf_worker(acct, script, worker_js, d1_ref, r2_opt, comm_name, allow_overwrite).await
    }).await.map_err(|e| e.to_string())?;

    let mut secret_pairs = Vec::new();
    for (k_name, cf_name) in [("webhook-hmac-secret", "GITHUB_WEBHOOK_SECRET"), ("events-hmac-secret", "EVENTS_WEBHOOK_SECRET"), ("session-secret", "SESSION_SECRET")] {
        if let Some(val) = read_keyring_optional(k_name).await? { secret_pairs.push((cf_name, val)); }
    }
    let refs: Vec<(&str, &str)> = secret_pairs.iter().map(|(k, v)| (*k, v.as_str())).collect();
    let refs_slice = refs.as_slice();
    let secrets_synced = run_with_cf_fallback(&state.http, &primary, fb, |c| async move {
        c.set_worker_secrets(acct, script, refs_slice).await
    }).await.map_err(|e| e.to_string())?;

    let _ = write_keyring_secret("cf-worker-url", worker_url.clone()).await;
    Ok(DeployGuildResult { worker_url, d1_database_id: d1_id, r2_bucket: r2_name, secrets_synced })
}

#[tauri::command]
async fn gh_device_start(state: State<'_, AppState>) -> Result<github::DeviceCodeResponse, String> {
    github::start_device_flow(&state.http, "https://github.com", github::resolved_client_id()).await
}

#[tauri::command]
async fn gh_device_poll(device_code: String, state: State<'_, AppState>) -> Result<github::DevicePollResult, String> {
    let (tok, interval) = github::poll_device_token(&state.http, "https://github.com", github::resolved_client_id(), &device_code).await?;
    match tok {
        Some(t) => { *state.gh_token.lock().unwrap() = Some(t); Ok(github::DevicePollResult::Complete { login: String::from("connected") }) }
        None => Ok(github::DevicePollResult::Pending { interval }),
    }
}

#[tauri::command]
fn gh_disconnect(state: State<'_, AppState>) {
    *state.gh_token.lock().unwrap() = None;
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn gh_create_and_seed_repo(
    repo_name: String, private_repo: bool, github_org: Option<String>, community_name: String,
    workers_url: String, d1_database_id: Option<String>, r2_bucket: Option<String>, forum_mode: Option<String>, state: State<'_, AppState>,
) -> Result<String, String> {
    let tok = state.gh_token.lock().unwrap().clone().ok_or_else(|| String::from("Sign in to GitHub first"))?;
    let repo_url = github::create_and_seed_repo(
        &state.http, github::GITHUB_API, &tok, &repo_name, private_repo, github_org.as_deref(),
        &community_name, &workers_url, d1_database_id.as_deref(), r2_bucket.as_deref(), forum_mode.as_deref().unwrap_or("cloudflare"),
    ).await?;
    let _ = write_keyring_secret("gh-repo-url", repo_url.clone()).await;
    Ok(repo_url)
}

#[tauri::command]
async fn save_download(app: AppHandle, name: String, bytes: Vec<u8>) -> Result<String, String> {
    let safe_name = validate_save_name(&name)?;
    let ext = safe_name.rsplit('.').next().unwrap_or("zip").to_owned();
    let picked = tokio::task::spawn_blocking(move || {
        app.dialog().file().set_file_name(&safe_name).add_filter("Guildalf export", &[ext.as_str()]).blocking_save_file()
    }).await.map_err(|e| e.to_string())?;
    let Some(file_path) = picked else { return Err(String::from("Save cancelled")); };
    let path_buf = file_path.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path_buf, bytes).map_err(|e| e.to_string())?;
    Ok(path_buf.display().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            secret_get, secret_has, secret_set, secret_delete, approve_ready, approve_answer,
            cf_connect, cf_disconnect, cf_accounts, cf_deploy_guildalf,
            gh_device_start, gh_device_poll, gh_disconnect, gh_create_and_seed_repo, save_download
        ])
        .setup(|app| {
            let open = MenuItem::with_id(app, "open", "Open Guildalf Desktop", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Guildalf Desktop", true, None::<&str>)?;
            let mut tray = TrayIconBuilder::with_id("guildalf").tooltip("Guildalf Desktop")
                .menu(&Menu::with_items(app, &[&open, &quit])?)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => if let Some(w) = app.get_webview_window("main") { let _ = w.show(); let _ = w.set_focus(); },
                    "quit" => app.exit(0),
                    _ => {}
                });
            if let Some(icon) = app.default_window_icon() { tray = tray.icon(icon.clone()); }
            if tray.build(app).is_ok() {
                app.state::<AppState>().has_tray.store(true, Ordering::Relaxed);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            let label = window.label();
            match event {
                WindowEvent::CloseRequested { api, .. } if label == "main" => {
                    if window.state::<AppState>().has_tray.load(Ordering::Relaxed) {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
                WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed if label.starts_with("approve-") => {
                    let state = window.state::<AppState>();
                    if let Some(tx) = state.pending_approve.lock().unwrap().remove(label) { let _ = tx.send(false); }
                    cleanup_pending_approval(&state, label);
                }
                _ => {}
            }
        })
        .build(tauri::generate_context!())
        .expect("Guildalf Desktop could not start");

    #[allow(unused_variables)]
    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event && let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
            let _ = w.set_focus();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secret_allowlist_and_ipc_readable_policy_enforce_write_only_credentials() {
        for readable in ["cf-worker-url", "gh-repo-url"] {
            assert_eq!(validate_secret_name(readable).unwrap(), readable);
            assert_eq!(validate_ipc_readable_secret(readable).unwrap(), readable);
        }
        for write_only in ["webhook-hmac-secret", "events-hmac-secret", "session-secret", "cf-api-token"] {
            assert_eq!(validate_secret_name(write_only).unwrap(), write_only);
            assert!(validate_ipc_readable_secret(write_only).is_err());
        }
        assert!(validate_secret_name("unknown-key").is_err());
        assert!(validate_ipc_readable_secret("unknown-key").is_err());
    }

    #[test]
    fn digest_payload_is_deterministic_sha256_hex() {
        let d1 = digest_payload("Deploy Guildalf Worker: my-guild\nD1 Database: guildalf-db");
        let d2 = digest_payload("Deploy Guildalf Worker: my-guild\nD1 Database: guildalf-db");
        assert_eq!(d1.len(), 64);
        assert_eq!(d1, d2);
        assert_ne!(d1, digest_payload("Deploy Guildalf Worker: tampered"));
    }

    #[test]
    fn save_name_validation_allows_scoped_extensions_and_blocks_traversal() {
        for ok in ["Guildalf-MCP.zip", "config.json", "guild.yml", "guild.config.yaml"] {
            assert_eq!(validate_save_name(ok).unwrap(), ok);
        }
        for bad in ["", ".zip", ".hidden.zip", "../x.zip", "a/b.json", "a\\b.yaml", "foo..bar.yml", "run.exe", "bad\n.json"] {
            assert!(validate_save_name(bad).is_err(), "{bad} should fail");
        }
    }

    #[test]
    fn pending_approval_rejects_non_approve_labels_missing_entries_and_bad_digest() {
        let state = AppState::default();
        assert!(read_pending_approval(&state, "main").is_err());
        assert!(read_pending_approval(&state, "approve-99").is_err());
        assert!(resolve_pending_approval(&state, "main", true, None).is_err());
        assert!(resolve_pending_approval(&state, "approve-99", true, None).is_err());

        let payload = String::from("Deploy Guildalf Worker: my-guild");
        let digest = digest_payload(&payload);
        let (tx, rx) = oneshot::channel();
        state.pending_payload.lock().unwrap().insert(String::from("approve-0"), payload.clone());
        state.pending_digest.lock().unwrap().insert(String::from("approve-0"), digest.clone());
        state.pending_approve.lock().unwrap().insert(String::from("approve-0"), tx);

        let env = read_pending_approval(&state, "approve-0").unwrap();
        assert_eq!(env.payload, payload);
        assert_eq!(env.digest_sha256, digest);
        assert!(!resolve_pending_approval(&state, "approve-0", true, Some(String::from("wrong"))).unwrap());
        assert!(!rx.blocking_recv().unwrap());
    }

    #[test]
    fn deploy_request_validates_d1_r2_worker_name_and_worker_js_before_wax_seal() {
        let base_req = || DeployGuildRequest {
            account_id: String::from("0123456789abcdef0123456789abcdef"),
            script_name: String::from("  My-Guild "),
            d1_name: Some(String::from(" guildalf_db ")),
            d1_database_id: None,
            r2_bucket: Some(String::from(" guild-media ")),
            community_name: String::from(" Colorado Founders "),
            worker_js: Some(String::from("export default {}")),
            summary_text: String::from("summary"),
            allow_overwrite: Some(false),
        };
        let ok = validate_deploy_request(base_req()).unwrap();
        assert_eq!(ok.script_name, "my-guild");
        assert_eq!(ok.d1_name, "guildalf_db");
        assert_eq!(ok.r2_bucket.as_deref(), Some("guild-media"));

        let mut bad_d1 = base_req();
        bad_d1.d1_name = Some(String::from("bad/db"));
        assert!(validate_deploy_request(bad_d1).is_err());

        let mut bad_r2 = base_req();
        bad_r2.r2_bucket = Some(String::from("ab"));
        assert!(validate_deploy_request(bad_r2).is_err());

        let mut bad_js = base_req();
        bad_js.worker_js = Some(String::from("   "));
        assert!(validate_deploy_request(bad_js).is_err());
    }

    #[test]
    fn cf_fallback_supports_split_workers_pkce_and_d1_api_token_across_steps() {
        use std::net::Ipv4Addr;
        use tokio::{io::{AsyncReadExt, AsyncWriteExt}, net::TcpListener};

        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
            let port = listener.local_addr().unwrap().port();
            tokio::spawn(async move {
                loop {
                    let Ok((mut sock, _)) = listener.accept().await else { break; };
                    tokio::spawn(async move {
                        let mut buf = Vec::new();
                        let mut tmp = [0u8; 4096];
                        let mut hdr_end_pos = None;
                        let mut content_len = 0usize;
                        loop {
                            let Ok(n) = sock.read(&mut tmp).await else { return; };
                            if n == 0 { break; }
                            buf.extend_from_slice(&tmp[..n]);
                            if hdr_end_pos.is_none()
                                && let Some(pos) = String::from_utf8_lossy(&buf).find("\r\n\r\n")
                            {
                                hdr_end_pos = Some(pos);
                                content_len = String::from_utf8_lossy(&buf[..pos])
                                    .lines()
                                    .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:")?.trim().parse::<usize>().ok())
                                    .unwrap_or(0);
                            }
                            if let Some(pos) = hdr_end_pos && buf.len() >= pos + 4 + content_len {
                                break;
                            }
                        }
                        let raw = String::from_utf8_lossy(&buf);
                        let req_line = raw.lines().next().unwrap_or("");
                        let path = req_line.split_whitespace().nth(1).unwrap_or("");
                        let auth = raw.lines()
                            .find(|l| l.to_ascii_lowercase().starts_with("authorization:"))
                            .unwrap_or("");
                        let is_pkce = auth.contains("pkce-workers-only");
                        let is_api_tok = auth.contains("api-d1-only");

                        let (status, body) = if path.contains("/d1/database") {
                            if is_api_tok {
                                ("200 OK", r#"{"success":true,"result":{"uuid":"db-split-42","name":"guildalf-db"}}"#)
                            } else {
                                ("403 Forbidden", r#"{"success":false,"errors":[{"message":"D1 forbidden for PKCE"}]}"#)
                            }
                        } else if path.contains("/workers/scripts/my-guild") && req_line.starts_with("GET ") {
                            if is_pkce {
                                ("404 Not Found", r#"{"success":false,"errors":[]}"#)
                            } else {
                                ("403 Forbidden", r#"{"success":false,"errors":[{"message":"Workers forbidden for D1 token"}]}"#)
                            }
                        } else if path.contains("/workers/subdomain") {
                            if is_pkce {
                                ("200 OK", r#"{"success":true,"result":{"subdomain":"co-guild"}}"#)
                            } else {
                                ("403 Forbidden", r#"{"success":false,"errors":[]}"#)
                            }
                        } else if path.contains("/workers/scripts/my-guild") {
                            if is_pkce {
                                ("200 OK", r#"{"success":true,"result":{"id":"ok"}}"#)
                            } else {
                                ("403 Forbidden", r#"{"success":false,"errors":[{"message":"Workers write forbidden for D1 token"}]}"#)
                            }
                        } else {
                            ("404 Not Found", r#"{"success":false,"errors":[]}"#)
                        };
                        let resp = format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                        let _ = sock.write_all(resp.as_bytes()).await;
                    });
                }
            });

            let http = reqwest::Client::new();
            let base = format!("http://127.0.0.1:{port}");
            let acct = "0123456789abcdef0123456789abcdef";
            let primary = "pkce-workers-only";
            let fb = Some("api-d1-only");

            let exists = run_with_cf_fallback_base(&http, &base, primary, fb, |c| async move {
                c.script_exists(acct, "my-guild").await
            }).await.unwrap();
            assert!(!exists);

            let db = run_with_cf_fallback_base(&http, &base, primary, fb, |c| async move {
                c.create_d1_database(acct, "guildalf-db").await
            }).await.unwrap();
            assert_eq!(db.uuid, "db-split-42");

            let d1_id = db.uuid.as_str();
            let url = run_with_cf_fallback_base(&http, &base, primary, fb, |c| async move {
                c.deploy_guildalf_worker(acct, "my-guild", "export default {}", d1_id, None, "Colorado Founders", false).await
            }).await.unwrap();
            assert_eq!(url, "https://my-guild.co-guild.workers.dev");

            let synced = run_with_cf_fallback_base(&http, &base, primary, fb, |c| async move {
                c.set_worker_secrets(acct, "my-guild", &[("GITHUB_WEBHOOK_SECRET", "whsec_split")]).await
            }).await.unwrap();
            assert_eq!(synced, vec![String::from("GITHUB_WEBHOOK_SECRET")]);
        });
    }
}

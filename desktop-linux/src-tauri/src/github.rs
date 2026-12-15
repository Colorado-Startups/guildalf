//! GitHub OAuth Device Flow (zero secret baked in app) + repo creation + Guildalf seed files.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// Pending owner registration, or override at compile time via `GUILDALF_GH_CLIENT_ID`.
pub const GITHUB_CLIENT_ID: &str = "GUILDALF_GH_OAUTH_CLIENT_ID_PENDING";
pub const GITHUB_API: &str = "https://api.github.com";
pub const UPSTREAM_GUILDALF_COMMIT: &str = "106847454ae6a9a9761116ea628b5f03b7d874d1";

pub fn resolved_client_id() -> &'static str {
    option_env!("GUILDALF_GH_CLIENT_ID").unwrap_or(GITHUB_CLIENT_ID)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceCodeResponse {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub enum DevicePollResult {
    Pending { interval: u64 },
    Complete { login: String },
}

pub fn scrub_token(msg: &str, token: &str) -> String {
    if token.is_empty() { msg.to_owned() } else { msg.replace(token, "...") }
}

fn validate_github_slug(name: &str, max_len: usize, allow_upper: bool, err: &str) -> Result<String, String> {
    let trimmed = if allow_upper { name.trim().to_owned() } else { name.trim().to_ascii_lowercase() };
    let valid = trimmed.bytes().all(|b| {
        b.is_ascii_digit() || b == b'-' || b.is_ascii_lowercase() || (allow_upper && b.is_ascii_uppercase())
    });
    if trimmed.is_empty() || trimmed.len() > max_len || !valid || trimmed.starts_with('-') || trimmed.ends_with('-') {
        return Err(err.to_owned());
    }
    Ok(trimmed)
}

pub fn validate_repo_name(name: &str) -> Result<String, String> {
    validate_github_slug(name, 64, false, "Repository name must use lowercase letters, digits, or hyphens")
}

pub fn validate_org_name(org: &str) -> Result<String, String> {
    validate_github_slug(org, 39, true, "GitHub organization name must use letters, digits, or hyphens")
}

pub fn validate_full_name(full_name: &str) -> Result<String, String> {
    let mut parts = full_name.trim().split('/');
    let (Some(owner), Some(repo), None) = (parts.next(), parts.next(), parts.next()) else {
        return Err(String::from("GitHub repository full_name must match owner/repo"));
    };
    let clean_owner = validate_org_name(owner)?;
    let repo_ok = !repo.is_empty()
        && repo.len() <= 100
        && !repo.starts_with('.')
        && !repo.contains("..")
        && repo.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.');
    if !repo_ok {
        return Err(String::from("GitHub repository full_name contains invalid characters"));
    }
    Ok(format!("{clean_owner}/{repo}"))
}

pub fn validate_workers_url(workers_url: &str) -> Result<String, String> {
    let trimmed = workers_url.trim().trim_end_matches('/');
    if !trimmed.starts_with("https://") {
        return Err(String::from("workers_url must start with https://"));
    }
    let parsed = url::Url::parse(trimmed).map_err(|_| String::from("workers_url must be a valid https URL"))?;
    if parsed.scheme() != "https" || parsed.host_str().is_none() || !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(String::from("workers_url must be a valid credential-free https URL"));
    }
    Ok(trimmed.to_owned())
}

pub fn build_guild_seed_files(
    repo_name: &str, community_name: &str, workers_url: &str, d1_database_id: Option<&str>, r2_bucket: Option<&str>, forum_mode: &str,
) -> Result<Vec<(String, String)>, String> {
    let clean_name = validate_repo_name(repo_name)?;
    let site_url = validate_workers_url(workers_url)?;
    let clean_comm = if community_name.trim().is_empty() { "My Community" } else { community_name.trim() };
    let mode = if forum_mode == "hybrid_discourse" { "hybrid_discourse" } else { "cloudflare" };
    let comm_yaml = serde_json::to_string(clean_comm).unwrap_or_else(|_| String::from("\"My Community\""));
    let host_yaml = serde_json::to_string(site_url.strip_prefix("https://").unwrap_or("guild.example.org"))
        .unwrap_or_else(|_| String::from("\"guild.example.org\""));
    let mut adventures = vec!["first-ascent", "summit-raids", "weekly-bounties", "region-cup", "demo-rally", "mentor-boost"];
    if mode == "hybrid_discourse" { adventures.push("discourse-bridge"); }
    let adventures_yaml = adventures.iter().map(|a| format!("  - {a}")).collect::<Vec<_>>().join("\n");

    let guild_config = format!(
        "# Guildalf Founder Community Configuration\ncommunity_name: {comm_yaml}\nprimary_domain: {host_yaml}\nforum_mode: \"{mode}\"\ndecision_ref: \"Decision 131\"\n\ntiers:\n  \
- {{ code: L0, name: Trailhead, hall: l0-trailhead, band: \"$0 to $10K\" }}\n  \
- {{ code: L1, name: Foothills, hall: l1-foothills, band: \"$10K to $200K\" }}\n  \
- {{ code: L2, name: Basecamp, hall: l2-basecamp, band: \"$200K to $1M\" }}\n  \
- {{ code: L3, name: Timberline, hall: l3-timberline, band: \"$1M to $10M\" }}\n  \
- {{ code: L4, name: Alpine, hall: l4-alpine, band: \"$10M to $100M\" }}\n  \
- {{ code: L5, name: 14er, hall: l5-14er, band: \"$100M+ / Exit\" }}\n\nadventures:\n{adventures_yaml}\n"
    );

    let product_lock = serde_json::to_string_pretty(&json!({
        "upstream": "Colorado-Startups/guildalf",
        "ref": "main",
        "commit": UPSTREAM_GUILDALF_COMMIT,
        "updatedAt": "2026-12-12T00:00:00Z"
    })).unwrap() + "\n";

    let bump_yml = String::from(
        "name: Bump Upstream Guildalf\n\non:\n  workflow_dispatch:\n  schedule:\n    - cron: \"0 15 * * 1\"\n\npermissions:\n  contents: write\n  pull-requests: write\n\njobs:\n  bump:\n    runs-on: ubuntu-latest\n    steps:\n      - name: Checkout repository\n        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n\n      - name: Setup Node.js 24\n        uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0\n        with:\n          node-version: \"24\"\n\n      - name: Check latest Colorado-Startups/guildalf main commit\n        id: check\n        run: |\n          LATEST=$(gh api repos/Colorado-Startups/guildalf/commits/main --jq '.sha')\n          if [[ ! \"$LATEST\" =~ ^[0-9a-f]{40}$ ]]; then\n            echo \"Invalid upstream SHA: $LATEST\" >&2\n            exit 1\n          fi\n          CURRENT=$(node -e \"console.log(JSON.parse(require('fs').readFileSync('product.lock','utf8')).commit)\")\n          echo \"latest=$LATEST\" >> \"$GITHUB_OUTPUT\"\n          echo \"current=$CURRENT\" >> \"$GITHUB_OUTPUT\"\n          SHORT=\"${LATEST:0:7}\"\n          OPEN_PRS=$(gh pr list --state open --search \"chore(lock): bump upstream guildalf to $SHORT in:title\" --json number --jq 'length')\n          if [ \"$LATEST\" != \"$CURRENT\" ] && [ \"$OPEN_PRS\" = \"0\" ]; then\n            echo \"changed=true\" >> \"$GITHUB_OUTPUT\"\n          else\n            echo \"changed=false\" >> \"$GITHUB_OUTPUT\"\n          fi\n        env:\n          GH_TOKEN: ${{ github.token }}\n\n      - name: Update product.lock and open draft PR\n        if: steps.check.outputs.changed == 'true'\n        run: |\n          BRANCH=\"chore/bump-guildalf-${GITHUB_RUN_NUMBER}\"\n          git config user.name \"github-actions[bot]\"\n          git config user.email \"41898282+github-actions[bot]@users.noreply.github.com\"\n          git checkout -b \"$BRANCH\"\n          node -e '\n            const fs = require(\"node:fs\");\n            const lock = JSON.parse(fs.readFileSync(\"product.lock\", \"utf8\"));\n            lock.commit = process.env.LATEST;\n            lock.updatedAt = new Date().toISOString();\n            fs.writeFileSync(\"product.lock\", JSON.stringify(lock, null, 2) + \"\\n\");\n          '\n          git add product.lock\n          git commit -s -m \"chore(lock): bump upstream guildalf to ${LATEST:0:7}\"\n          git push origin \"$BRANCH\"\n          if ! gh pr create --draft --title \"chore(lock): bump upstream guildalf to ${LATEST:0:7}\" --body \"Updates \\`product.lock\\` to \\`Colorado-Startups/guildalf@${LATEST}\\`.\"; then\n            git push origin --delete \"$BRANCH\" || true\n            echo \"Enable Settings > Actions > General > Allow GitHub Actions to create and approve pull requests.\" >&2\n            exit 1\n          fi\n        env:\n          LATEST: ${{ steps.check.outputs.latest }}\n          GH_TOKEN: ${{ github.token }}\n",
    );

    let db_id = d1_database_id.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("REPLACE_WITH_D1_DATABASE_ID");
    let mut wrangler_val = json!({
        "name": clean_name, "main": "src/index.ts", "compatibility_date": "2026-12-10", "compatibility_flags": ["nodejs_compat"],
        "observability": { "enabled": true, "logs": { "enabled": true, "head_sampling_rate": 1 }, "traces": { "enabled": true, "head_sampling_rate": 0.1 } },
        "d1_databases": [{ "binding": "DB", "database_name": format!("{clean_name}-db"), "database_id": db_id, "migrations_dir": "migrations" }],
        "vars": { "COMMUNITY_NAME": clean_comm, "SITE_URL": site_url }
    });
    if let Some(bucket) = r2_bucket.map(str::trim).filter(|s| !s.is_empty()) {
        wrangler_val["r2_buckets"] = json!([{ "binding": "MEDIA", "bucket_name": bucket }]);
    }

    Ok(vec![
        (String::from("guild.config.yaml"), guild_config),
        (String::from("product.lock"), product_lock),
        (String::from(".github/workflows/bump.yml"), bump_yml),
        (String::from("wrangler.jsonc"), serde_json::to_string_pretty(&wrangler_val).unwrap() + "\n"),
    ])
}

pub async fn start_device_flow(http: &reqwest::Client, oauth_base: &str, client_id: &str) -> Result<DeviceCodeResponse, String> {
    if client_id.contains("PENDING") || client_id.trim().is_empty() {
        return Err(String::from("Guildalf GitHub OAuth Client ID awaits owner registration."));
    }
    let resp = http.post(format!("{oauth_base}/login/device/code"))
        .header("accept", "application/json")
        .form(&[("client_id", client_id), ("scope", "public_repo repo workflow")])
        .send().await.map_err(|e| e.without_url().to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitHub Device Flow start returned HTTP {}", resp.status().as_u16()));
    }
    resp.json::<DeviceCodeResponse>().await.map_err(|e| e.to_string())
}

pub async fn poll_device_token(http: &reqwest::Client, oauth_base: &str, client_id: &str, device_code: &str) -> Result<(Option<String>, u64), String> {
    #[derive(Deserialize)]
    struct Resp { access_token: Option<String>, error: Option<String>, interval: Option<u64> }
    let resp = http.post(format!("{oauth_base}/login/oauth/access_token"))
        .header("accept", "application/json")
        .form(&[("client_id", client_id), ("device_code", device_code), ("grant_type", "urn:ietf:params:oauth:grant-type:device_code")])
        .send().await.map_err(|e| e.without_url().to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitHub Device Flow poll returned HTTP {}", resp.status().as_u16()));
    }
    let parsed: Resp = resp.json().await.map_err(|e| e.to_string())?;
    if let Some(tok) = parsed.access_token { return Ok((Some(tok), 0)); }
    match parsed.error.as_deref() {
        Some("authorization_pending") | Some("slow_down") => Ok((None, parsed.interval.unwrap_or(5))),
        Some(other) => Err(format!("GitHub sign-in stopped: {other}")),
        None => Err(String::from("GitHub Device Flow returned empty response")),
    }
}

#[allow(clippy::too_many_arguments)]
pub async fn create_and_seed_repo(
    http: &reqwest::Client, api_base: &str, gh_token: &str, repo_name: &str, private_repo: bool, github_org: Option<&str>,
    community_name: &str, workers_url: &str, d1_database_id: Option<&str>, r2_bucket: Option<&str>, forum_mode: &str,
) -> Result<String, String> {
    use base64::Engine as _;
    if gh_token.trim().is_empty() {
        return Err(String::from("Sign in to GitHub first"));
    }
    let clean_name = validate_repo_name(repo_name)?;
    let seeds = build_guild_seed_files(&clean_name, community_name, workers_url, d1_database_id, r2_bucket, forum_mode)?;
    let create_url = match github_org.map(str::trim).filter(|s| !s.is_empty()) {
        Some(org) => format!("{api_base}/orgs/{}/repos", validate_org_name(org)?),
        None => format!("{api_base}/user/repos"),
    };
    let create = http.post(create_url).bearer_auth(gh_token).header("user-agent", "guildalf-desktop/1.0.0").header("accept", "application/vnd.github+json")
        .json(&json!({ "name": clean_name, "private": private_repo, "auto_init": true, "description": "Founder community vault scaffolded with Guildalf Desktop on Cloudflare Free Workers and D1" }))
        .send().await.map_err(|e| scrub_token(&e.without_url().to_string(), gh_token))?;
    if !create.status().is_success() {
        return Err(format!("GitHub repo creation returned HTTP {}", create.status().as_u16()));
    }
    let info: Value = create.json().await.map_err(|e| scrub_token(&e.to_string(), gh_token))?;
    let raw_full = info["full_name"].as_str().ok_or_else(|| String::from("Missing repo full_name"))?;
    let full_name = validate_full_name(raw_full)?;
    let html_url = info["html_url"].as_str().unwrap_or("").to_owned();

    for (path, content) in seeds {
        let encoded = base64::engine::general_purpose::STANDARD.encode(content.as_bytes());
        let put = http.put(format!("{api_base}/repos/{full_name}/contents/{path}"))
            .bearer_auth(gh_token).header("user-agent", "guildalf-desktop/1.0.0").header("accept", "application/vnd.github+json")
            .json(&json!({ "message": format!("feat: add Guildalf seed file {path}"), "content": encoded }))
            .send().await.map_err(|e| scrub_token(&e.without_url().to_string(), gh_token))?;
        if !put.status().is_success() {
            return Err(format!("Failed seeding {path}: HTTP {}", put.status().as_u16()));
        }
    }
    // Enable Actions PR creation without widening default_workflow_permissions from read.
    let _ = http.put(format!("{api_base}/repos/{full_name}/actions/permissions/workflow"))
        .bearer_auth(gh_token).header("user-agent", "guildalf-desktop/1.0.0").header("accept", "application/vnd.github+json")
        .json(&json!({ "can_approve_pull_request_reviews": true }))
        .send().await;
    Ok(if html_url.is_empty() { format!("https://github.com/{full_name}") } else { html_url })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::Ipv4Addr;
    use tokio::{io::{AsyncReadExt, AsyncWriteExt}, net::TcpListener};

    #[test]
    fn validate_repo_full_name_workers_url_and_empty_scrub_guards() {
        assert_eq!(validate_repo_name("My-Guild-1").unwrap(), "my-guild-1");
        for bad in ["-bad", "bad-", "bad/name", "../escape", "   ", &"a".repeat(65)] {
            assert!(validate_repo_name(bad).is_err());
        }
        assert_eq!(validate_full_name("octocat/my-guild").unwrap(), "octocat/my-guild");
        for bad in ["noslash", "../evil/repo", "owner/repo/extra", "owner/bad?q=1", "owner/.."] {
            assert!(validate_full_name(bad).is_err(), "{bad} should fail");
        }
        assert_eq!(validate_workers_url("https://my-guild.workers.dev/").unwrap(), "https://my-guild.workers.dev");
        for bad in ["http://insecure.workers.dev", "", "https://user:pass@my-guild.workers.dev"] {
            assert!(validate_workers_url(bad).is_err(), "{bad} should fail");
        }
        assert_eq!(scrub_token("network error", ""), "network error");
        assert_eq!(scrub_token("token ghp_secret bad", "ghp_secret"), "token ... bad");
    }

    #[test]
    fn build_guild_seed_files_emits_complete_bump_yml_and_rejects_bad_urls() {
        assert!(build_guild_seed_files("colorado-guild", "CO", "http://bad.workers.dev", None, None, "cloudflare").is_err());
        let cardless = build_guild_seed_files("colorado-guild", "Colorado \"Founders\"", "https://colorado-guild.workers.dev", Some("d1-uuid-123"), None, "cloudflare").unwrap();
        assert_eq!(cardless.len(), 4);
        let cfg = &cardless.iter().find(|(p, _)| p == "guild.config.yaml").unwrap().1;
        assert!(cfg.contains("community_name: \"Colorado \\\"Founders\\\"\"") && cfg.contains("forum_mode: \"cloudflare\""));
        assert!(!cfg.contains("\u{2014}"));

        let lock: Value = serde_json::from_str(&cardless.iter().find(|(p, _)| p == "product.lock").unwrap().1).unwrap();
        assert_eq!(lock["upstream"], "Colorado-Startups/guildalf");
        assert_eq!(lock["commit"], UPSTREAM_GUILDALF_COMMIT);

        let bump = &cardless.iter().find(|(p, _)| p == ".github/workflows/bump.yml").unwrap().1;
        assert!(bump.contains("actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"));
        assert!(bump.contains("actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1"));
        assert!(bump.contains("echo \"changed=true\" >> \"$GITHUB_OUTPUT\""));
        assert!(bump.contains("echo \"changed=false\" >> \"$GITHUB_OUTPUT\""));
        assert!(bump.contains("OPEN_PRS=$(gh pr list --state open"));
        assert!(bump.contains("if: steps.check.outputs.changed == 'true'"));
        assert!(bump.contains("git commit -s"));
        assert!(bump.contains("gh pr create --draft"));

        let wrangler = &cardless.iter().find(|(p, _)| p == "wrangler.jsonc").unwrap().1;
        assert!(wrangler.contains("\"database_id\": \"d1-uuid-123\"") && !wrangler.contains("r2_buckets") && !wrangler.contains("MCP_PROTOCOL_VERSION"));

        let with_r2 = build_guild_seed_files("colorado-guild", "Colorado Founders", "https://colorado-guild.workers.dev", Some("d1-uuid-123"), Some("guild-media"), "hybrid_discourse").unwrap();
        assert!(with_r2.iter().find(|(p, _)| p == "wrangler.jsonc").unwrap().1.contains("\"guild-media\""));
        assert!(with_r2.iter().find(|(p, _)| p == "guild.config.yaml").unwrap().1.contains("discourse-bridge"));
    }

    #[test]
    fn device_flow_rejects_pending_id_and_requests_workflow_scope() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
            let port = listener.local_addr().unwrap().port();
            let (tx, rx) = tokio::sync::oneshot::channel();
            tokio::spawn(async move {
                let (mut sock, _) = listener.accept().await.unwrap();
                let mut buf = [0u8; 4096];
                let n = sock.read(&mut buf).await.unwrap();
                let _ = tx.send(String::from_utf8_lossy(&buf[..n]).into_owned());
                let body = r#"{"device_code":"dev1","user_code":"ABCD-1234","verification_uri":"https://github.com/login/device","expires_in":900,"interval":5}"#;
                let resp = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                sock.write_all(resp.as_bytes()).await.unwrap();
            });
            let http = reqwest::Client::new();
            assert!(start_device_flow(&http, &format!("http://127.0.0.1:{port}"), GITHUB_CLIENT_ID).await.is_err());
            let res = start_device_flow(&http, &format!("http://127.0.0.1:{port}"), "Ov23liLiveClientId").await.unwrap();
            assert_eq!(res.user_code, "ABCD-1234");
            assert!(rx.await.unwrap().contains("workflow"));
        });
    }

    #[test]
    fn create_and_seed_repo_configures_workflow_pr_permissions_and_seeds_files() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
            let port = listener.local_addr().unwrap().port();
            let (tx, rx) = tokio::sync::oneshot::channel();
            tokio::spawn(async move {
                let mut reqs = Vec::new();
                for step in 0..6 {
                    let (mut sock, _) = listener.accept().await.unwrap();
                    let mut buf = Vec::new();
                    let mut tmp = [0u8; 4096];
                    loop {
                        let n = sock.read(&mut tmp).await.unwrap();
                        if n == 0 { break; }
                        buf.extend_from_slice(&tmp[..n]);
                        let s = String::from_utf8_lossy(&buf);
                        if let Some(hdr_end) = s.find("\r\n\r\n") {
                            let cl = s[..hdr_end].lines()
                                .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:")?.trim().parse::<usize>().ok())
                                .unwrap_or(0);
                            if buf.len() >= hdr_end + 4 + cl { break; }
                        }
                    }
                    reqs.push(String::from_utf8_lossy(&buf).into_owned());
                    let body = if step == 0 {
                        r#"{"full_name":"octocat/my-guild","html_url":"https://github.com/octocat/my-guild"}"#
                    } else {
                        r#"{"ok":true}"#
                    };
                    let resp = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                    sock.write_all(resp.as_bytes()).await.unwrap();
                }
                let _ = tx.send(reqs);
            });
            let http = reqwest::Client::new();
            let url = create_and_seed_repo(
                &http, &format!("http://127.0.0.1:{port}"), "ghp_mock", "my-guild", false, None,
                "Colorado Founders", "https://my-guild.workers.dev", Some("db-1"), None, "cloudflare",
            ).await.unwrap();
            assert_eq!(url, "https://github.com/octocat/my-guild");
            let reqs = rx.await.unwrap();
            let wf_req = reqs.iter().find(|r| r.contains("/repos/octocat/my-guild/actions/permissions/workflow")).unwrap();
            let wf_body = wf_req.split("\r\n\r\n").nth(1).unwrap_or("");
            assert!(wf_body.contains("\"can_approve_pull_request_reviews\":true"));
            assert!(!wf_body.contains("default_workflow_permissions"));
            assert!(!wf_body.contains("write"));
        });
    }
}

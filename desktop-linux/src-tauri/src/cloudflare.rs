//! $0 Cloudflare Free Tier D1 + optional R2 + Guildalf Worker + Secret deployer.
//! Deploys with `keep_bindings: ["secret_text"]` so re-deploys preserve Worker secrets.
//! Never echoes bearer tokens or Worker secret values in error strings.

use std::fmt;

use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const API: &str = "https://api.cloudflare.com/client/v4";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Account {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct D1Database {
    pub uuid: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", content = "detail", rename_all = "kebab-case")]
#[allow(dead_code)]
pub enum DeployError {
    NotConnected,
    Expired,
    NoAccess,
    PlanLimit(String),
    Refused(String),
    Network(String),
}

impl fmt::Display for DeployError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotConnected => f.write_str("Connect Cloudflare or save a Cloudflare API token first"),
            Self::Expired => f.write_str("Cloudflare session expired; reconnect or update your API token"),
            Self::NoAccess => f.write_str("Cloudflare token lacks permission for this resource (HTTP 403)"),
            Self::PlanLimit(msg) | Self::Refused(msg) | Self::Network(msg) => f.write_str(msg),
        }
    }
}

pub fn validate_account_id(id: &str) -> Result<&str, DeployError> {
    let trimmed = id.trim();
    if trimmed.len() == 32 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(trimmed)
    } else {
        Err(DeployError::Refused(String::from("Invalid Cloudflare account ID format")))
    }
}

fn validate_slug(name: &str, min_len: usize, allow_underscore: bool, err: &str) -> Result<String, DeployError> {
    let clean = name.trim().to_ascii_lowercase();
    let valid_chars = clean.bytes().all(|b| {
        b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || (allow_underscore && b == b'_')
    });
    if clean.len() < min_len || clean.len() > 63 || !valid_chars || clean.starts_with('-') || clean.ends_with('-') {
        return Err(DeployError::Refused(err.to_owned()));
    }
    Ok(clean)
}

pub fn validate_script_name(name: &str) -> Result<String, DeployError> {
    validate_slug(name, 1, false, "Worker name must be lowercase letters, digits, or hyphens")
}

pub fn validate_d1_name(name: &str) -> Result<String, DeployError> {
    validate_slug(name, 1, true, "D1 database name must use lowercase letters, digits, hyphens, or underscores")
}

pub fn validate_r2_bucket_name(name: &str) -> Result<String, DeployError> {
    validate_slug(name, 3, false, "R2 bucket name must be 3 to 63 lowercase letters, digits, or hyphens")
}

pub fn validate_subdomain(sub: &str) -> Result<String, DeployError> {
    let trimmed = sub.trim();
    if trimmed.is_empty()
        || trimmed.len() > 63
        || !trimmed.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        || trimmed.starts_with('-')
        || trimmed.ends_with('-')
    {
        return Err(DeployError::Refused(String::from("Cloudflare workers.dev subdomain contains invalid characters")));
    }
    Ok(trimmed.to_owned())
}

pub fn scrub(msg: &str, secret: &str) -> String {
    if secret.is_empty() { msg.to_owned() } else { msg.replace(secret, "...") }
}

pub fn build_starter_guildalf_worker_js(script_name: &str, community_name: &str) -> String {
    let clean = validate_script_name(script_name).unwrap_or_else(|_| String::from("guildalf"));
    let safe_comm = serde_json::to_string(community_name.trim()).unwrap_or_else(|_| String::from("\"Guildalf Community\""));
    format!(
        "const COMMUNITY_NAME = {safe_comm};\n\
const TOOLS = [{{ name: 'guild_status', description: 'Return Guildalf Worker and D1 status', inputSchema: {{ type: 'object', properties: {{}} }} }}];\n\
function isPlainObject(v) {{ return v !== null && typeof v === 'object' && !Array.isArray(v); }}\n\
function readJson(req, data) {{\n  \
if (req.method !== 'GET' && req.method !== 'HEAD') return Response.json({{ error: 'method_not_allowed' }}, {{ status: 405, headers: {{ allow: 'GET, HEAD' }} }});\n  \
const res = Response.json(data, {{ status: 200 }});\n  \
return req.method === 'HEAD' ? new Response(null, {{ status: 200, headers: res.headers }}) : res;\n\
}}\n\
function dispatchRpc(rpc, env) {{\n  \
const LEGACY_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];\n  \
const LATEST_PROTOCOL = '2026-07-28';\n  \
const id = isPlainObject(rpc) ? (rpc.id ?? null) : null;\n  \
if (!isPlainObject(rpc) || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return {{ jsonrpc: '2.0', id, error: {{ code: -32600, message: 'Invalid Request' }} }};\n  \
const isNotification = !Object.prototype.hasOwnProperty.call(rpc, 'id') || rpc.id === undefined;\n  \
if (isNotification || rpc.method === 'notifications/initialized') return null;\n  \
if (rpc.method === 'server/discover') return {{ jsonrpc: '2.0', id, result: {{ protocolVersion: LATEST_PROTOCOL, supportedVersions: [LATEST_PROTOCOL, ...LEGACY_PROTOCOLS], supportedProtocolVersions: [LATEST_PROTOCOL, ...LEGACY_PROTOCOLS], serverInfo: {{ name: 'guildalf-mcp', version: '1.0.0' }}, capabilities: {{ tools: {{}} }}, _meta: {{ 'io.modelcontextprotocol/protocolVersion': LATEST_PROTOCOL }} }} }};\n  \
if (rpc.method === 'initialize') {{\n    \
const reqVer = typeof rpc.params?.protocolVersion === 'string' ? rpc.params.protocolVersion : '';\n    \
const envDefault = LEGACY_PROTOCOLS.includes(env.MCP_PROTOCOL_VERSION) ? env.MCP_PROTOCOL_VERSION : '2025-11-25';\n    \
const protocolVersion = LEGACY_PROTOCOLS.includes(reqVer) ? reqVer : envDefault;\n    \
return {{ jsonrpc: '2.0', id, result: {{ protocolVersion, serverInfo: {{ name: 'guildalf-mcp', version: '1.0.0' }}, capabilities: {{ tools: {{}} }} }} }};\n  \
}}\n  \
if (rpc.method === 'ping') return {{ jsonrpc: '2.0', id, result: {{}} }};\n  \
if (rpc.method === 'tools/list') return {{ jsonrpc: '2.0', id, result: {{ tools: TOOLS }} }};\n  \
if (rpc.method === 'tools/call' && rpc.params?.name === 'guild_status') return {{ jsonrpc: '2.0', id, result: {{ content: [{{ type: 'text', text: JSON.stringify({{ ok: true, script: '{clean}', d1: Boolean(env.DB), r2: Boolean(env.MEDIA) }}) }}] }} }};\n  \
return {{ jsonrpc: '2.0', id, error: {{ code: -32601, message: 'Method not found' }} }};\n\
}}\n\
export default {{ async fetch(req, env) {{\n  \
const u = new URL(req.url);\n  \
if (u.pathname === '/health') return readJson(req, {{ ok: true, service: 'guildalf', script: '{clean}', community: env.COMMUNITY_NAME || COMMUNITY_NAME, storage: {{ d1: Boolean(env.DB), r2: Boolean(env.MEDIA) }} }});\n  \
if (u.pathname === '/mcp') {{\n    \
if (req.method === 'OPTIONS') return new Response(null, {{ status: 204, headers: {{ allow: 'POST, OPTIONS' }} }});\n    \
if (req.method !== 'POST') return Response.json({{ error: 'Method not allowed; use POST /mcp' }}, {{ status: 405, headers: {{ allow: 'POST, OPTIONS' }} }});\n    \
let rpc; try {{ rpc = await req.json(); }} catch {{ return Response.json({{ jsonrpc: '2.0', id: null, error: {{ code: -32700, message: 'Parse error' }} }}, {{ status: 400 }}); }}\n    \
if (Array.isArray(rpc)) {{\n      \
if (rpc.length === 0) return Response.json({{ jsonrpc: '2.0', id: null, error: {{ code: -32600, message: 'Invalid Request' }} }}, {{ status: 400 }});\n      \
const out = rpc.map((item) => dispatchRpc(item, env)).filter((res) => res !== null);\n      \
const proto = out.map((res) => res?.result?.protocolVersion).find((v) => typeof v === 'string');\n      \
return out.length ? Response.json(out, {{ status: 200, headers: proto ? {{ 'MCP-Protocol-Version': proto }} : undefined }}) : new Response(null, {{ status: 202 }});\n    }}\n    \
const res = dispatchRpc(rpc, env);\n    \
if (res === null) return new Response(null, {{ status: 202 }});\n    \
const proto = typeof res?.result?.protocolVersion === 'string' ? res.result.protocolVersion : '';\n    \
return Response.json(res, {{ status: res.error ? (res.error.code === -32601 ? 404 : 400) : 200, headers: proto ? {{ 'MCP-Protocol-Version': proto }} : undefined }});\n  }}\n  \
if (u.pathname === '/') return readJson(req, {{ ok: true, service: 'guildalf', script: '{clean}', mcpUrl: `${{u.origin}}/mcp` }});\n  \
return Response.json({{ error: 'not_found' }}, {{ status: 404 }});\n}} }};\n"
    )
}

/// Builds Cloudflare script upload multipart body preserving existing secrets (`keep_bindings`).
pub fn build_guildalf_worker_multipart(
    worker_js: &str,
    d1_database_id: &str,
    r2_bucket: Option<&str>,
    community_name: &str,
    site_url: &str,
) -> (String, Vec<u8>) {
    let boundary = "GuildalfBoundary7e9a2b";
    let mut bindings = vec![
        json!({ "type": "d1", "name": "DB", "id": d1_database_id }),
        json!({ "type": "plain_text", "name": "COMMUNITY_NAME", "text": community_name }),
        json!({ "type": "plain_text", "name": "SITE_URL", "text": site_url }),
    ];
    if let Some(bucket) = r2_bucket.map(str::trim).filter(|s| !s.is_empty()) {
        bindings.push(json!({ "type": "r2_bucket", "name": "MEDIA", "bucket_name": bucket }));
    }
    let meta = json!({
        "main_module": "worker.mjs",
        "compatibility_date": "2026-12-10",
        "compatibility_flags": ["nodejs_compat"],
        "bindings": bindings,
        "keep_bindings": ["secret_text"]
    });
    let mut body = Vec::new();
    for (disp, ct, data) in [
        ("form-data; name=\"metadata\"", "application/json", meta.to_string().as_bytes()),
        ("form-data; name=\"worker.mjs\"; filename=\"worker.mjs\"", "application/javascript+module", worker_js.as_bytes()),
    ] {
        body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: {disp}\r\nContent-Type: {ct}\r\n\r\n").as_bytes());
        body.extend_from_slice(data);
        body.extend_from_slice(b"\r\n");
    }
    body.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    (format!("multipart/form-data; boundary={boundary}"), body)
}

pub struct Client<'a> {
    pub http: &'a reqwest::Client,
    pub base: &'a str,
    pub bearer: &'a str,
}

impl<'a> Client<'a> {
    async fn call_json(
        &self,
        method: Method,
        path: &str,
        body: Option<(String, Vec<u8>)>,
        extra_secret: Option<&str>,
    ) -> Result<Value, DeployError> {
        let clean = |raw: &str| extra_secret.map_or_else(|| scrub(raw, self.bearer), |s| scrub(&scrub(raw, self.bearer), s));
        let mut req = self.http.request(method, format!("{}{path}", self.base)).bearer_auth(self.bearer);
        if let Some((ct, bytes)) = body {
            req = req.header("content-type", ct).body(bytes);
        }
        let resp = req.send().await.map_err(|e| DeployError::Network(clean(&e.without_url().to_string())))?;
        let status = resp.status().as_u16();
        let text = resp.text().await.map_err(|e| DeployError::Network(clean(&e.to_string())))?;
        let parsed: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
        if (200..300).contains(&status) && parsed["success"] == true {
            return Ok(parsed.get("result").cloned().unwrap_or(Value::Null));
        }
        match status {
            401 => Err(DeployError::Expired),
            403 => Err(DeployError::NoAccess),
            _ => Err(DeployError::Refused(clean(
                parsed["errors"].as_array().and_then(|a| a.first()).and_then(|e| e["message"].as_str()).unwrap_or("Cloudflare refused request"),
            ))),
        }
    }

    async fn resource_exists(&self, path: &str, label: &str) -> Result<bool, DeployError> {
        let resp = self.http.request(Method::GET, format!("{}{path}", self.base)).bearer_auth(self.bearer)
            .send().await.map_err(|e| DeployError::Network(scrub(&e.without_url().to_string(), self.bearer)))?;
        match resp.status().as_u16() {
            200..300 => Ok(true),
            404 => Ok(false),
            401 => Err(DeployError::Expired),
            403 => Err(DeployError::NoAccess),
            status => Err(DeployError::Refused(format!("Cloudflare returned HTTP {status} checking {label}"))),
        }
    }

    pub async fn script_exists(&self, account_id: &str, script_name: &str) -> Result<bool, DeployError> {
        let (acct, script) = (validate_account_id(account_id)?, validate_script_name(script_name)?);
        self.resource_exists(&format!("/accounts/{acct}/workers/scripts/{script}"), "Worker name").await
    }

    pub async fn list_accounts(&self) -> Result<Vec<Account>, DeployError> {
        let res = self.call_json(Method::GET, "/accounts?per_page=50&page=1", None, None).await?;
        serde_json::from_value(res).map_err(|e| DeployError::Network(scrub(&e.to_string(), self.bearer)))
    }

    pub async fn create_d1_database(&self, account_id: &str, db_name: &str) -> Result<D1Database, DeployError> {
        let (acct, clean_name) = (validate_account_id(account_id)?, validate_d1_name(db_name)?);
        let body = json!({ "name": clean_name }).to_string().into_bytes();
        match self.call_json(Method::POST, &format!("/accounts/{acct}/d1/database"), Some((String::from("application/json"), body)), None).await {
            Ok(val) => serde_json::from_value(val).map_err(|e| DeployError::Network(scrub(&e.to_string(), self.bearer))),
            Err(DeployError::Refused(msg)) if msg.to_ascii_lowercase().contains("already exists") => {
                let list = self.call_json(Method::GET, &format!("/accounts/{acct}/d1/database?name={clean_name}"), None, None).await?;
                let dbs: Vec<D1Database> = serde_json::from_value(list).map_err(|e| DeployError::Network(scrub(&e.to_string(), self.bearer)))?;
                dbs.into_iter().find(|d| d.name == clean_name).ok_or(DeployError::Refused(msg))
            }
            Err(err) => Err(err),
        }
    }

    pub async fn ensure_optional_r2_bucket(&self, account_id: &str, bucket_name: Option<&str>) -> Result<Option<String>, DeployError> {
        let Some(raw) = bucket_name.map(str::trim).filter(|s| !s.is_empty()) else { return Ok(None); };
        let (acct, bucket) = (validate_account_id(account_id)?, validate_r2_bucket_name(raw)?);
        if !self.resource_exists(&format!("/accounts/{acct}/r2/buckets/{bucket}"), "R2 bucket").await? {
            let body = json!({ "name": bucket }).to_string().into_bytes();
            self.call_json(Method::POST, &format!("/accounts/{acct}/r2/buckets"), Some((String::from("application/json"), body)), None).await?;
        }
        Ok(Some(bucket))
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn deploy_guildalf_worker(
        &self, account_id: &str, script_name: &str, worker_js: &str, d1_database_id: &str,
        r2_bucket: Option<&str>, community_name: &str, allow_overwrite: bool,
    ) -> Result<String, DeployError> {
        let (acct, script) = (validate_account_id(account_id)?, validate_script_name(script_name)?);
        if d1_database_id.trim().is_empty() {
            return Err(DeployError::Refused(String::from("D1 database ID is required before deploying Guildalf Worker")));
        }
        if worker_js.trim().is_empty() {
            return Err(DeployError::Refused(String::from("Worker JavaScript bundle cannot be empty")));
        }
        let clean_r2 = match r2_bucket.map(str::trim).filter(|s| !s.is_empty()) {
            Some(b) => Some(validate_r2_bucket_name(b)?),
            None => None,
        };
        let sub = self.call_json(Method::GET, &format!("/accounts/{acct}/workers/subdomain"), None, None).await?;
        let subdomain = validate_subdomain(sub["subdomain"].as_str().ok_or_else(|| {
            DeployError::Refused(String::from("Enable workers.dev subdomain in Cloudflare dashboard first"))
        })?)?;
        if !allow_overwrite && self.script_exists(acct, &script).await? {
            return Err(DeployError::Refused(format!(
                "Worker '{script}' appeared on this account before upload; allow overwrite or pick a new name"
            )));
        }
        let site_url = format!("https://{script}.{subdomain}.workers.dev");
        let form = build_guildalf_worker_multipart(worker_js, d1_database_id.trim(), clean_r2.as_deref(), community_name.trim(), &site_url);
        self.call_json(Method::PUT, &format!("/accounts/{acct}/workers/scripts/{script}"), Some(form), None).await?;
        let sub_body = json!({ "enabled": true, "previews_enabled": false }).to_string().into_bytes();
        self.call_json(Method::POST, &format!("/accounts/{acct}/workers/scripts/{script}/subdomain"), Some((String::from("application/json"), sub_body)), None).await?;
        Ok(site_url)
    }

    pub async fn set_worker_secrets(&self, account_id: &str, script_name: &str, secrets: &[(&str, &str)]) -> Result<Vec<String>, DeployError> {
        let (acct, script) = (validate_account_id(account_id)?, validate_script_name(script_name)?);
        let mut applied = Vec::new();
        for &(name, value) in secrets {
            if name.trim().is_empty() || value.trim().is_empty() { continue; }
            let body = json!({ "name": name.trim(), "text": value, "type": "secret_text" }).to_string().into_bytes();
            self.call_json(Method::PUT, &format!("/accounts/{acct}/workers/scripts/{script}/secrets"), Some((String::from("application/json"), body)), Some(value)).await?;
            applied.push(name.trim().to_owned());
        }
        Ok(applied)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::Ipv4Addr;
    use tokio::{io::{AsyncReadExt, AsyncWriteExt}, net::TcpListener};

    #[test]
    fn validation_and_scrub_enforce_formats_and_redact_tokens() {
        assert_eq!(validate_account_id("0123456789abcdef0123456789abcdef").unwrap(), "0123456789abcdef0123456789abcdef");
        assert!(validate_account_id("short").is_err());
        assert!(validate_account_id("zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz").is_err());

        assert_eq!(validate_script_name("  My-Guild-1 ").unwrap(), "my-guild-1");
        for bad in ["-bad", "bad-", "bad_name", &"a".repeat(64)] {
            assert!(validate_script_name(bad).is_err());
        }
        assert_eq!(validate_subdomain("co-guild").unwrap(), "co-guild");
        for bad in ["", "UpperCase", "evil.com/path", "-lead", "trail-"] {
            assert!(validate_subdomain(bad).is_err());
        }
        assert_eq!(scrub("bearer cf_tok_999 failed", "cf_tok_999"), "bearer ... failed");
        assert_eq!(scrub("no secret here", ""), "no secret here");
    }

    #[test]
    fn starter_worker_mcp_handles_initialize_notifications_options_and_get() {
        let js = build_starter_guildalf_worker_js("my-guild", "Colorado Founders");
        assert!(js.contains("rpc.method === 'initialize'") && js.contains("rpc.method === 'server/discover'"));
        assert!(js.contains("LEGACY_PROTOCOLS") && js.contains("LATEST_PROTOCOL") && js.contains("MCP-Protocol-Version") && js.contains("status: res.error ? (res.error.code === -32601 ? 404 : 400) : 200"));
        assert!(js.contains("const isNotification = !Object.prototype.hasOwnProperty.call(rpc, 'id') || rpc.id === undefined;"));
        assert!(js.contains("if (isNotification || rpc.method === 'notifications/initialized') return null;"));
        assert!(js.contains("if (res === null) return new Response(null, { status: 202 });"));
        assert!(js.contains("if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { allow: 'POST, OPTIONS' } });"));
        assert!(js.contains("if (req.method !== 'POST') return Response.json({ error: 'Method not allowed; use POST /mcp' }, { status: 405, headers: { allow: 'POST, OPTIONS' } });"));
        assert!(js.contains("function readJson(req, data)"));
        assert!(js.contains("if (req.method !== 'GET' && req.method !== 'HEAD') return Response.json({ error: 'method_not_allowed' }, { status: 405, headers: { allow: 'GET, HEAD' } });"));
        assert!(js.contains("return req.method === 'HEAD' ? new Response(null, { status: 200, headers: res.headers }) : res;"));
        assert!(js.contains("if (u.pathname === '/health') return readJson(req, { ok: true, service: 'guildalf', script: 'my-guild', community: env.COMMUNITY_NAME || COMMUNITY_NAME, storage: { d1: Boolean(env.DB), r2: Boolean(env.MEDIA) } });"));
        assert!(js.contains("if (u.pathname === '/') return readJson(req, { ok: true, service: 'guildalf', script: 'my-guild', mcpUrl: `${u.origin}/mcp` });"));
        assert!(!js.contains(&format!("/.well-known/{}-{}-{}", "oauth", "protected", "resource")));
        assert!(js.ends_with("return Response.json({ error: 'not_found' }, { status: 404 });\n} };\n"));
        assert!(!js.ends_with("{ status: 200 });\n} };\n"));
    }

    #[test]
    fn multipart_binds_d1_keeps_secret_text_and_handles_optional_r2() {
        let (_ct, no_r2) = build_guildalf_worker_multipart("export default {}", "d1-uuid-1", None, "Colorado Founders", "https://my-guild.co.workers.dev");
        let text = String::from_utf8_lossy(&no_r2);
        assert!(text.contains("\"type\":\"d1\"") && text.contains("\"name\":\"DB\""));
        assert!(text.contains("\"keep_bindings\":[\"secret_text\"]"));
        assert!(!text.contains("MCP_PROTOCOL_VERSION"));
        assert!(!text.contains("r2_bucket"));

        let (_ct2, with_r2) = build_guildalf_worker_multipart("export default {}", "d1-uuid-1", Some("guild-media"), "Colorado Founders", "https://my-guild.co.workers.dev");
        let text2 = String::from_utf8_lossy(&with_r2);
        assert!(text2.contains("\"type\":\"r2_bucket\"") && text2.contains("\"bucket_name\":\"guild-media\""));
    }

    #[test]
    fn cloudflare_d1_r2_deploy_and_secrets_flow_against_mock_api() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
            let port = listener.local_addr().unwrap().port();
            tokio::spawn(async move {
                for step in 0..9 {
                    let (mut sock, _) = listener.accept().await.unwrap();
                    let mut buf = [0u8; 8192];
                    let _ = sock.read(&mut buf).await.unwrap();
                    let (status, body) = match step {
                        0 => ("200 OK", r#"{"success":true,"result":[{"id":"0123456789abcdef0123456789abcdef","name":"CO"}]}"#),
                        1 => ("200 OK", r#"{"success":true,"result":{"uuid":"db-uuid-42","name":"guildalf-db"}}"#),
                        2 => ("404 Not Found", r#"{"success":false,"errors":[]}"#),
                        3 => ("200 OK", r#"{"success":true,"result":{"name":"guild-media"}}"#),
                        4 => ("200 OK", r#"{"success":true,"result":{"subdomain":"co-guild"}}"#),
                        5 => ("404 Not Found", r#"{"success":false,"errors":[]}"#),
                        _ => ("200 OK", r#"{"success":true,"result":{"id":"ok"}}"#),
                    };
                    let resp = format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                    sock.write_all(resp.as_bytes()).await.unwrap();
                }
            });
            let http = reqwest::Client::new();
            let base = format!("http://127.0.0.1:{port}");
            let client = Client { http: &http, base: &base, bearer: "tok_cf_mock" };
            let acct = "0123456789abcdef0123456789abcdef";
            assert_eq!(client.list_accounts().await.unwrap()[0].id, acct);
            let db = client.create_d1_database(acct, "guildalf-db").await.unwrap();
            assert_eq!(db.uuid, "db-uuid-42");
            assert_eq!(client.ensure_optional_r2_bucket(acct, None).await.unwrap(), None);
            assert_eq!(client.ensure_optional_r2_bucket(acct, Some("guild-media")).await.unwrap(), Some(String::from("guild-media")));
            let url = client.deploy_guildalf_worker(acct, "my-guild", "export default {}", &db.uuid, Some("guild-media"), "Colorado Founders", false).await.unwrap();
            assert_eq!(url, "https://my-guild.co-guild.workers.dev");
            assert_eq!(client.set_worker_secrets(acct, "my-guild", &[("GITHUB_WEBHOOK_SECRET", "whsec_123")]).await.unwrap(), vec![String::from("GITHUB_WEBHOOK_SECRET")]);
        });
    }

    #[test]
    fn deploy_guildalf_worker_refuses_pre_put_conflict_and_invalid_subdomain() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
            let port = listener.local_addr().unwrap().port();
            tokio::spawn(async move {
                for step in 0..3 {
                    let (mut sock, _) = listener.accept().await.unwrap();
                    let mut buf = [0u8; 4096];
                    let _ = sock.read(&mut buf).await.unwrap();
                    let body = match step {
                        0 => r#"{"success":true,"result":{"subdomain":"co-guild"}}"#,
                        1 => r#"{"success":true,"result":{"id":"existing"}}"#,
                        _ => r#"{"success":true,"result":{"subdomain":"bad.sub/path"}}"#,
                    };
                    let resp = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                    sock.write_all(resp.as_bytes()).await.unwrap();
                }
            });
            let http = reqwest::Client::new();
            let base = format!("http://127.0.0.1:{port}");
            let client = Client { http: &http, base: &base, bearer: "tok_cf_mock" };
            let acct = "0123456789abcdef0123456789abcdef";
            let err = client.deploy_guildalf_worker(acct, "my-guild", "export default {}", "db-1", None, "CO", false).await.unwrap_err();
            assert!(matches!(err, DeployError::Refused(m) if m.contains("appeared on this account")));
            let err2 = client.deploy_guildalf_worker(acct, "my-guild", "export default {}", "db-1", None, "CO", false).await.unwrap_err();
            assert!(matches!(err2, DeployError::Refused(m) if m.contains("subdomain")));
        });
    }
}

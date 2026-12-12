//! Cloudflare OAuth 2.0 Authorization Code with PKCE (S256) on an ephemeral 127.0.0.1 listener.
//! Requests workers-scripts.admin only so setup stays on Cloudflare's $0 No-Card Free Tier.

use std::{
    fmt,
    net::Ipv4Addr,
    sync::Arc,
    time::{Duration, Instant},
};

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use sha2::{Digest, Sha256};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    sync::{Semaphore, mpsc, oneshot},
};

/// Pending owner registration, or override at compile time via `GUILDALF_CF_CLIENT_ID`.
pub const CLIENT_ID: &str = "GUILDALF_CF_OAUTH_CLIENT_ID_PENDING";
pub const SCOPE: &str = "workers-scripts.admin";
pub const AUTHORIZE_URL: &str = "https://dash.cloudflare.com/oauth2/auth";
pub const TOKEN_URL: &str = "https://dash.cloudflare.com/oauth2/token";
pub const WAIT: Duration = Duration::from_secs(600);
const READ: Duration = Duration::from_secs(10);

pub fn resolved_client_id() -> &'static str {
    option_env!("GUILDALF_CF_CLIENT_ID").unwrap_or(CLIENT_ID)
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(tag = "kind", content = "detail", rename_all = "kebab-case")]
pub enum ConnectError {
    NotConfigured(String),
    Denied,
    Refused(String),
    TimedOut,
    Cancelled,
    Network(String),
    Local(String),
}

impl fmt::Display for ConnectError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotConfigured(msg)
            | Self::Refused(msg)
            | Self::Network(msg)
            | Self::Local(msg) => f.write_str(msg),
            Self::Denied => f.write_str("Cloudflare sign-in was cancelled on the consent screen"),
            Self::TimedOut => f.write_str("Cloudflare sign-in timed out after 10 minutes"),
            Self::Cancelled => f.write_str("Cloudflare sign-in cancelled"),
        }
    }
}

pub struct Token {
    secret: String,
    expires_at: Instant,
}

impl fmt::Debug for Token {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Token")
            .field("secret", &"<redacted>")
            .finish()
    }
}

impl Token {
    pub fn from_raw(secret: String, ttl_secs: u64) -> Self {
        Self {
            secret,
            expires_at: Instant::now() + Duration::from_secs(ttl_secs.saturating_sub(60)),
        }
    }

    pub fn bearer(&self) -> Result<&str, ConnectError> {
        if Instant::now() >= self.expires_at {
            Err(ConnectError::Refused(String::from(
                "Cloudflare session expired; reconnect Cloudflare",
            )))
        } else {
            Ok(&self.secret)
        }
    }
}

pub fn is_client_configured(client_id: &str) -> bool {
    !client_id.trim().is_empty() && !client_id.contains("PENDING")
}

pub fn random_urlsafe(bytes: usize) -> Result<String, ConnectError> {
    let mut raw = vec![0u8; bytes];
    getrandom::fill(&mut raw)
        .map_err(|e| ConnectError::Local(format!("OS randomness failed: {e}")))?;
    Ok(URL_SAFE_NO_PAD.encode(&raw))
}

pub fn pkce_challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

pub fn authorize_url(
    base: &str,
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    challenge: &str,
) -> Result<String, ConnectError> {
    if !is_client_configured(client_id) {
        return Err(ConnectError::NotConfigured(String::from(
            "Guildalf Cloudflare OAuth Client ID awaits owner registration.",
        )));
    }
    let mut u = url::Url::parse(base)
        .map_err(|e| ConnectError::Local(format!("Bad authorize URL: {e}")))?;
    u.query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("scope", SCOPE)
        .append_pair("state", state)
        .append_pair("code_challenge", challenge)
        .append_pair("code_challenge_method", "S256");
    Ok(u.to_string())
}

pub fn parse_callback_target(target: &str, expected_state: &str) -> Result<String, ConnectError> {
    let u = url::Url::parse(&format!("http://127.0.0.1{target}"))
        .map_err(|_| ConnectError::Local(String::from("Malformed callback URI")))?;
    let (mut code, mut state, mut error) = (None, None, None);
    for (k, v) in u.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "state" => state = Some(v.into_owned()),
            "error" => error = Some(v.into_owned()),
            _ => {}
        }
    }
    if state.as_deref() != Some(expected_state) {
        return Err(ConnectError::Refused(String::from(
            "OAuth state mismatch; try connecting again",
        )));
    }
    if let Some(err) = error {
        return Err(if err == "access_denied" {
            ConnectError::Denied
        } else {
            ConnectError::Refused(err)
        });
    }
    code.filter(|c| !c.is_empty())
        .ok_or_else(|| ConnectError::Refused(String::from("Missing authorization code")))
}

fn http_html_response(status: &str, body: &str) -> String {
    format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nContent-Security-Policy: default-src 'none'\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
}

pub async fn run_loopback_pkce(
    http: &reqwest::Client,
    client_id: &str,
    auth_base: &str,
    token_url: &str,
    open_browser: impl FnOnce(String) -> Result<(), String>,
    mut cancel_rx: oneshot::Receiver<()>,
) -> Result<Token, ConnectError> {
    if !is_client_configured(client_id) {
        return Err(ConnectError::NotConfigured(String::from(
            "Guildalf Cloudflare OAuth Client ID awaits owner registration.",
        )));
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .await
        .map_err(|e| ConnectError::Local(e.to_string()))?;
    let port = listener
        .local_addr()
        .map_err(|e| ConnectError::Local(e.to_string()))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");
    let state = random_urlsafe(24)?;
    let verifier = random_urlsafe(32)?;
    let url = authorize_url(
        auth_base,
        client_id,
        &redirect_uri,
        &state,
        &pkce_challenge(&verifier),
    )?;
    open_browser(url).map_err(ConnectError::Local)?;

    let (tx, mut rx) = mpsc::channel::<Result<String, ConnectError>>(4);
    let expected = state.clone();
    let conn_sem = Arc::new(Semaphore::new(8));
    let server = tokio::spawn(async move {
        let deadline = tokio::time::sleep(WAIT);
        tokio::pin!(deadline);
        loop {
            tokio::select! {
                _ = &mut deadline => { let _ = tx.send(Err(ConnectError::TimedOut)).await; break; }
                accepted = listener.accept() => {
                    let Ok((mut sock, _)) = accepted else { continue; };
                    let Ok(permit) = Arc::clone(&conn_sem).try_acquire_owned() else {
                        drop(sock);
                        continue;
                    };
                    let (expected_conn, tx_conn) = (expected.clone(), tx.clone());
                    tokio::spawn(async move {
                        let _permit = permit;
                        let mut buf = vec![0u8; 4096];
                        if let Ok(Ok(n)) = tokio::time::timeout(READ, sock.read(&mut buf)).await {
                            let req = String::from_utf8_lossy(&buf[..n]);
                            let target = req.lines().next().and_then(|l| l.split_whitespace().nth(1)).unwrap_or("/");
                            if target.split('?').next().unwrap_or(target) != "/callback" {
                                let resp = http_html_response("404 Not Found", "<html><body><h1>Not found</h1></body></html>");
                                let _ = sock.write_all(resp.as_bytes()).await;
                                return;
                            }
                            let res = parse_callback_target(target, &expected_conn);
                            if matches!(res, Err(ConnectError::Refused(ref m)) if m.contains("state mismatch")) {
                                let resp = http_html_response("400 Bad Request", "<html><body><h1>Sign-in state mismatch</h1><p>Return to Guildalf Desktop.</p></body></html>");
                                let _ = sock.write_all(resp.as_bytes()).await;
                                return;
                            }
                            let resp = if res.is_ok() {
                                http_html_response("200 OK", "<html><body><h1>Connected to Guildalf Desktop</h1><p>Return to Guildalf Desktop.</p></body></html>")
                            } else {
                                http_html_response("400 Bad Request", "<html><body><h1>Sign-in incomplete</h1><p>Return to Guildalf Desktop.</p></body></html>")
                            };
                            let _ = sock.write_all(resp.as_bytes()).await;
                            let _ = tx_conn.send(res).await;
                        }
                    });
                }
            }
        }
    });

    let code = tokio::select! {
        _ = &mut cancel_rx => { server.abort(); return Err(ConnectError::Cancelled); }
        msg = rx.recv() => { server.abort(); msg.unwrap_or(Err(ConnectError::TimedOut))? }
    };

    #[derive(serde::Deserialize)]
    struct TokenResp {
        access_token: String,
        expires_in: Option<u64>,
    }

    let res = http
        .post(token_url)
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", client_id),
            ("code", code.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("code_verifier", verifier.as_str()),
        ])
        .send()
        .await
        .map_err(|e| ConnectError::Network(e.without_url().to_string()))?;
    if !res.status().is_success() {
        return Err(ConnectError::Refused(format!(
            "Cloudflare token exchange failed (HTTP {})",
            res.status().as_u16()
        )));
    }
    let parsed: TokenResp = res
        .json()
        .await
        .map_err(|e| ConnectError::Network(e.to_string()))?;
    Ok(Token::from_raw(
        parsed.access_token,
        parsed.expires_in.unwrap_or(3600),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[test]
    fn pkce_challenge_matches_rfc7636_vector() {
        assert_eq!(
            pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn is_client_configured_and_authorize_url_validate_pending_ids() {
        assert!(!is_client_configured(CLIENT_ID));
        assert!(!is_client_configured("   "));
        assert!(is_client_configured("cf-live-client-id-123"));
        assert_eq!(resolved_client_id(), option_env!("GUILDALF_CF_CLIENT_ID").unwrap_or(CLIENT_ID));

        let err = authorize_url(
            AUTHORIZE_URL,
            CLIENT_ID,
            "http://127.0.0.1:4555/callback",
            "st",
            "ch",
        )
        .unwrap_err();
        assert!(matches!(err, ConnectError::NotConfigured(_)));

        let auth = authorize_url(
            AUTHORIZE_URL,
            "cf-live-client-id-123",
            "http://127.0.0.1:4555/callback",
            "st",
            "ch",
        )
        .unwrap();
        assert!(auth.contains("client_id=cf-live-client-id-123"));
        assert!(auth.contains("code_challenge_method=S256"));
    }

    #[test]
    fn token_bearer_enforces_expiry_and_redacts_debug() {
        let valid = Token::from_raw(String::from("tok_secret_value"), 1800);
        assert_eq!(valid.bearer().unwrap(), "tok_secret_value");
        let debug_text = format!("{valid:?}");
        assert!(debug_text.contains("<redacted>"));
        assert!(!debug_text.contains("tok_secret_value"));

        let expired = Token::from_raw(String::from("tok_old_value"), 30);
        assert!(matches!(expired.bearer(), Err(ConnectError::Refused(_))));
    }

    #[test]
    fn callback_rejects_state_mismatch_and_access_denied() {
        assert_eq!(
            parse_callback_target("/callback?code=c1&state=wrong", "ok"),
            Err(ConnectError::Refused(String::from(
                "OAuth state mismatch; try connecting again"
            )))
        );
        assert_eq!(
            parse_callback_target("/callback?error=access_denied&state=ok", "ok"),
            Err(ConnectError::Denied)
        );
        assert_eq!(
            parse_callback_target("/callback?code=goodcode&state=ok", "ok"),
            Ok(String::from("goodcode"))
        );
    }

    #[test]
    fn loopback_pkce_exchanges_code_via_mock_server() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        rt.block_on(async {
            let mock_token = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
            let tport = mock_token.local_addr().unwrap().port();
            tokio::spawn(async move {
                let (mut s, _) = mock_token.accept().await.unwrap();
                let mut b = [0u8; 2048];
                let _ = s.read(&mut b).await.unwrap();
                let body = r#"{"access_token":"tok_fictional_123","expires_in":1800}"#;
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                s.write_all(resp.as_bytes()).await.unwrap();
            });
            let http = reqwest::Client::new();
            let (_ctx, cancel_rx) = oneshot::channel();
            let tok = run_loopback_pkce(
                &http,
                "live-client-id-123",
                AUTHORIZE_URL,
                &format!("http://127.0.0.1:{tport}/token"),
                |auth_url| {
                    let parsed = url::Url::parse(&auth_url).unwrap();
                    let pairs: std::collections::HashMap<_, _> =
                        parsed.query_pairs().into_owned().collect();
                    let ruri = pairs["redirect_uri"].clone();
                    let st = pairs["state"].clone();
                    std::thread::spawn(move || {
                        let port = url::Url::parse(&ruri).unwrap().port().unwrap();
                        use std::io::{Read, Write};
                        let mut bad = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
                        bad.write_all(b"GET /other HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
                            .unwrap();
                        let mut buf = [0u8; 512];
                        let n = bad.read(&mut buf).unwrap();
                        assert!(String::from_utf8_lossy(&buf[..n]).starts_with("HTTP/1.1 404"));

                        let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
                        let req = format!(
                            "GET /callback?code=abc_code&state={st} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"
                        );
                        stream.write_all(req.as_bytes()).unwrap();
                        let n2 = stream.read(&mut buf).unwrap();
                        assert!(String::from_utf8_lossy(&buf[..n2]).starts_with("HTTP/1.1 200 OK"));
                    });
                    Ok(())
                },
                cancel_rx,
            )
            .await
            .unwrap();
            assert_eq!(tok.bearer().unwrap(), "tok_fictional_123");
        });
    }
}

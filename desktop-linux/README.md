# Guildalf Desktop (Free Linux Open-Source Edition)

[![Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-005DE0.svg)](../LICENSE)
[![Tauri 2](https://img.shields.io/badge/Shell-Tauri%202-001970.svg)](src-tauri/tauri.conf.json)

Free, Apache-2.0 Linux desktop installer and setup companion for **Guildalf** across three ecosystems (`GitHub + Cloudflare + AI Desktop MCP`). Packaged for **AppImage** and **.deb**, or compiled directly from source with Cargo and Node 24+.

## Architecture and Security Model

```mermaid
flowchart LR
  UI["Strict TS UI (Brand Navy #001970, strict CSP)"] --> IPC["Tauri 2 Scoped Capabilities"]
  IPC --> KR["Linux OS Keyring (Secret Service: write-only credentials)"]
  IPC --> WS["Isolated Wax Seal Window (approve-*, SHA-256 verified)"]
  WS --> CF["Cloudflare PKCE S256 / Free Tier Worker + D1"]
  IPC --> GH["GitHub Device Flow + Seeded Guild Vault"]
  UI --> ZIP["13-Surface MCP ZIP Export (save_download)"]
```

| Layer | Security Control | File |
| --- | --- | --- |
| Window CSP | `script-src 'self'`, `style-src 'self'`, `object-src 'none'`, zero inline JS/CSS | [`src-tauri/tauri.conf.json`](src-tauri/tauri.conf.json) |
| IPC Capabilities | Main window denies `create-webview-window` and `window:allow-destroy`; `approve-*` scoped to `approve_ready` / `approve_answer` | [`src-tauri/capabilities/default.json`](src-tauri/capabilities/default.json) |
| OS Keyring | `webhook-hmac-secret`, `events-hmac-secret`, `session-secret`, and `cf-api-token` are write-only from IPC | [`src-tauri/src/lib.rs`](src-tauri/src/lib.rs) |
| Wax Seal | Separate `approve-*` window verifies SHA-256 payload digest before D1 or Worker deploy | [`src/approve.ts`](src/approve.ts) |
| OAuth | Cloudflare PKCE S256 on ephemeral `127.0.0.1` loopback; GitHub Device Flow with zero embedded secret | [`src-tauri/src/oauth.rs`](src-tauri/src/oauth.rs) |
| Licensing | 100% Apache-2.0 inside `desktop-linux/` (zero Discourse plugin or theme assets imported) | [`src-tauri/Cargo.toml`](src-tauri/Cargo.toml) |

## Install and Build on Linux

### Prebuilt Packages (`AppImage` and `.deb`)

1. Download the `.AppImage` or `.deb` artifact from GitHub Releases (`Colorado-Startups/guildalf`).
2. For AppImage: `chmod +x Guildalf-Desktop_*.AppImage && ./Guildalf-Desktop_*.AppImage`
3. For Debian / Ubuntu: `sudo apt install ./guildalf-desktop_*.deb`

### Build from Source

System dependencies on Debian / Ubuntu:

```bash
sudo apt-get update
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev \
  libxdo-dev \
  libssl-dev \
  libgtk-3-dev
```

Build the strict TS bundle, run unit tests, and run Rust tests:

```bash
node desktop-linux/prepare-bundle.mjs
node --test desktop-linux/test/*.test.ts
cargo test --locked --manifest-path desktop-linux/src-tauri/Cargo.toml
```

Build `.AppImage` and `.deb` bundles via Tauri CLI:

```bash
cargo tauri build --manifest-path desktop-linux/src-tauri/Cargo.toml
```

## 5-Quest Setup Flow (`800 XP`)

| Quest | Focus | XP |
| --- | --- | --- |
| `Q1` | Configure MCP endpoint and export 13-surface `Guildalf-MCP.zip` | `150` |
| `Q2` | Sign in via GitHub Device Flow and seed `guild.config.yaml`, `product.lock`, `wrangler.jsonc`, `bump.yml` | `150` |
| `Q3` | Connect Cloudflare PKCE (or API token), store write-only secrets, verify Wax Seal, deploy Worker + D1 | `200` |
| `Q4` | Configure L0-L5 tiers, 30-day Sparks Karma, 8 trophies, and forum mode (`private_metric_usd` hidden) | `150` |
| `Q5` | Enable Guild Adventures and ship your verified 13-surface MCP bundle (`L5 14er`) | `150` |

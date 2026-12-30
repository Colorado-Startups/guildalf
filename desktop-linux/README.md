# Guildalf Desktop (Free Linux Open-Source Edition)

[![Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-005DE0.svg)](../LICENSE)
[![Tauri 2](https://img.shields.io/badge/Shell-Tauri%202-001970.svg)](src-tauri/tauri.conf.json)

Free, Apache-2.0 Linux desktop installer and setup companion for **Guildalf** across three ecosystems (`GitHub + Cloudflare + AI Desktop MCP`). Packaged for **AppImage** and **.deb**, or compiled directly from source with Cargo and Node 24+.

Live public OSS demo sandbox: [`https://guildalf-demo.coloradostartups.workers.dev`](https://guildalf-demo.coloradostartups.workers.dev) (`DEMO_MODE=true`, `/mcp` enabled).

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

1. Download the `.AppImage`, `.deb`, and `SHA256SUMS` from [GitHub Releases](https://github.com/Colorado-Startups/guildalf/releases) (or the `linux-packages` workflow artifact from [`linux-release.yml`](../.github/workflows/linux-release.yml)).
2. Verify checksums: `sha256sum -c SHA256SUMS`
3. For AppImage: `chmod +x Guildalf-Desktop_*.AppImage && ./Guildalf-Desktop_*.AppImage`
4. For Debian / Ubuntu: `sudo apt install ./guildalf-desktop_*.deb`

### Release Workflow (`linux-v*` Tags)

The [`.github/workflows/linux-release.yml`](../.github/workflows/linux-release.yml) workflow runs on `ubuntu-22.04` with `NO_STRIP: true` when a `linux-v*` tag is pushed or when triggered manually via `workflow_dispatch`. It builds `.AppImage` and `.deb` bundles, writes `SHA256SUMS`, uploads the `linux-packages` artifact, and attaches release assets via `gh release` on `linux-v*` tags.

Manual release attach example after downloading `linux-packages`:

```bash
gh release create linux-v1.0.0 *.AppImage *.deb SHA256SUMS \
  --title "Guildalf Desktop linux-v1.0.0" \
  --generate-notes
```

### Build from Source

System dependencies on Debian / Ubuntu (`ubuntu-22.04`+):

```bash
sudo apt-get update
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev \
  build-essential \
  curl \
  wget \
  file \
  libxdo-dev \
  libssl-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev \
  patchelf \
  libgtk-3-dev
```

Install the Worker JS toolchain (including `@colorado-startups/character-kit`), build the strict TS bundle, run unit tests, and run Rust tests:

```bash
npm ci --prefix worker
node desktop-linux/prepare-bundle.mjs
node --test desktop-linux/test/*.test.ts
cargo test --locked --manifest-path desktop-linux/src-tauri/Cargo.toml
```

Build `.AppImage` and `.deb` bundles via Tauri CLI (`NO_STRIP=true` prevents `linuxdeploy` from stripping modern glibc RELR sections):

```bash
cd desktop-linux
NO_STRIP=true npx --yes @tauri-apps/cli@2.13.0 build --bundles appimage,deb -- --locked
```

## 5-Quest Setup Flow (`800 XP`)

| Quest | Focus | XP |
| --- | --- | --- |
| `Q1` | Configure MCP endpoint and export 13-surface `Guildalf-MCP.zip` | `150` |
| `Q2` | Sign in via GitHub Device Flow and seed `guild.config.yaml`, `product.lock`, `wrangler.jsonc`, `bump.yml` | `150` |
| `Q3` | Connect Cloudflare PKCE (or API token), store write-only secrets, verify Wax Seal, deploy Worker + D1 | `200` |
| `Q4` | Configure Level 0 to Level 5 tiers, 30-day Sparks Karma, 8 trophies, and forum mode (`private_metric_usd` hidden) | `150` |
| `Q5` | Enable Guild Adventures and ship your verified 13-surface MCP bundle (`Level 5 14er`) | `150` |

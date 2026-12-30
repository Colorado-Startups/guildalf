# Guildalf (`GILD-alf`)

[![Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-005DE0.svg)](LICENSE)
[![Cloudflare Free Edge](https://img.shields.io/badge/Stack-GitHub%20%2B%20Cloudflare%20%2B%20MCP-001970.svg)](worker/wrangler.jsonc)

Open-source AI-powered **Hero Agent** (gamified founder community platform) running 100% inside **three ecosystems** (`GitHub + Cloudflare + AI Desktop MCP`). Built for Colorado Startups with zero external VPS servers, zero third-party database accounts, and `$0` Free Tier deployability on Cloudflare Workers, D1, R2, and Email Routing.

| Instance | URL | Notes |
| --- | --- | --- |
| Live community instance | [`https://guild.coloradostartups.org`](https://guild.coloradostartups.org) | Production Colorado Startups community (`301` redirect from `community.coloradostartups.org`) |
| Live public OSS demo | [`https://guildalf-demo.coloradostartups.workers.dev`](https://guildalf-demo.coloradostartups.workers.dev) | Open sandbox with `Demo Sign-In` (`DEMO_MODE=true`) and `/mcp` |
| Official MCP Registry | `io.github.Colorado-Startups/guildalf@0.3.0` | Published active server manifest ([`server.json`](server.json)) |
| OpenAI Agent Plugins ZIP | [`scripts/package-plugins.ts`](scripts/package-plugins.ts) | Run `node scripts/package-plugins.ts --openai-zip` to generate `guildalf-openai-plugin.zip`; generation is not directory approval |
| Free Linux Desktop | [`desktop-linux/README.md`](desktop-linux/README.md) | Apache-2.0 `.AppImage` + `.deb` via [GitHub Releases](https://github.com/Colorado-Startups/guildalf/releases/tag/linux-v0.1.0) |
| Roadmap & Agent Handoff | [Project Board `#30`](https://github.com/orgs/Colorado-Startups/projects/30) | Session-sized feature/refactor cards, defect [Issues](https://github.com/Colorado-Startups/guildalf/issues), and [Agent Handoff Wiki](https://github.com/Colorado-Startups/guildalf/wiki/Agent-Handoff) |

## Architecture

```mermaid
flowchart LR
  GH["1. GitHub Repo + Webhooks (+25 Sparks)"] --> W["2. Cloudflare Worker (Guildalf SSR + API + /mcp)"]
  W --> D1["Cloudflare D1 (SQLite: Halls, Topics, Tiers, Sparks)"]
  W --> R2["Cloudflare R2 (Media & Exports)"]
  EM["Cloudflare Email Routing"] --> W
  W --> MCP["3. Streamable HTTP /mcp -> AI Desktop Apps"]
```

## Capabilities

| Layer | Component | What It Ships | License |
| --- | --- | --- | --- |
| Declarative config | [`blueprints/guildalf.yaml`](blueprints/guildalf.yaml) and [`Colorado preset`](blueprints/presets/colorado.yaml) | Generic blueprint plus explicit Colorado Decision 131 tiers, regions, Sparks weights and caps; automatic feed synchronization remains roadmap work | Apache-2.0 |
| Database schema & FTS5 | [`worker/migrations/`](worker/migrations/0001_init.sql) | D1 tables through migration `0009_pq_auth_and_badge_bridge.sql` for halls, topics, replies, spark events, kudos logs, sessions, trophies, adventures, streak ledger, FTS5 search, server-only `private_metric_usd`, PQ WebAuthn passkeys, `ML-KEM-768` encrypted TOTP factors, OAuth 2.1 AI connectors, password credentials, Webseidon SSO replay guards, and PII-free Quest Badge Bridge deliveries | Apache-2.0 |
| Domain & Karma engine | [`worker/src/domain.ts`](worker/src/domain.ts) | Dual-track progression (`Revenue-Led` / `Capital-Led`), private-dollar redaction, anti-gaming kudos & welcome caps, HMAC verification | Apache-2.0 |
| Auth & CRUD guardrails | [`worker/src/auth.ts`](worker/src/auth.ts), [`worker/src/pq-auth.ts`](worker/src/pq-auth.ts), [`worker/src/badge-bridge.ts`](worker/src/badge-bridge.ts) | `@colorado-startups/post-quantum-encrypted-logins` (`^0.2.0`) standalone logins (`/login`, `/security`, WebAuthn L3 Passkeys, `ML-KEM-768` TOTP, password auth, OAuth 2.1 AI connectors, public `ML-DSA-65` JWKS at `/.well-known/jwks.json`), optional Webseidon `ML-DSA-65` PQ SSO (strict Guild/website auth isolation, host-only cookies, 403 RP/issuer guard), signed one-way PII-free Quest Badge Bridge, GitHub OAuth, normalized base64url HMAC-SHA256 `guildalf_session` signing (with non-breaking legacy hex dual-verify and transparent rotation), explicit Demo Mode, and `character-kit` `Sec-Fetch-Site` + `Origin` CSRF verification | Apache-2.0 |
| Trophies, Streaks & Raids | [`worker/src/gamification.ts`](worker/src/gamification.ts) | 8 canonical Trophies, permanent Renown, 1.5x Stage-Down Mentor boost, Streak Forger (1 Grace Shield / 30d), Summit Raids, Bounties, Segmented Leaderboards | Apache-2.0 |
| Remote MCP server | [`worker/src/mcp.ts`](worker/src/mcp.ts) | Streamable HTTP `/mcp` discovery, A2A `/.well-known/agent-card.json` (`a2a/1.0`) and SEP-2127 `/mcp/server-card` via `@colorado-startups/character-kit@^1.9.0`, and 7 read-only JSON-RPC 2.0 tools | Apache-2.0 |
| Brand Navy Web App UI | [`worker/src/html.ts`](worker/src/html.ts) | Interactive SSR views + external [`static-app.ts`](worker/src/static-app.ts) (`/app.js`), [`keeper-asset.ts`](worker/src/keeper-asset.ts) portrait & favicons, Character HUD, Trophies, Quests, FTS5 Search, and strict `script-src 'self'` CSP | Apache-2.0 |
| Optional Discourse bridge | [`worker/src/discourse-bridge.ts`](worker/src/discourse-bridge.ts) | HMAC-SHA256 Discourse Adventure webhook Karma sync for the optional [`discourse/`](discourse/LICENSE-SCOPE.md) plugin | Apache-2.0 / GPL-2.0 (`discourse/`) |
| Edge router & webhooks | [`worker/src/index.ts`](worker/src/index.ts) | HTML routes, JSON APIs, GitHub merged-PR webhook (`+25` Sparks), and Events check-in webhook (`+20` Sparks) | Apache-2.0 |
| Public demo sandbox config | [`worker/wrangler.demo.jsonc`](worker/wrangler.demo.jsonc) | Sandbox Worker config (`guildalf-demo`, `DEMO_MODE=true`, `guildalf-demo-db` placeholder) with zero committed secrets | Apache-2.0 |
| Free Linux Desktop | [`desktop-linux/README.md`](desktop-linux/README.md) | Tauri 2 shell (`ubuntu-22.04` `.AppImage` & `.deb`), OS Keyring write-only secrets, Wax Seal approvals, 13-surface MCP ZIP | Apache-2.0 |

## Founder Tiers and Privacy

Founders advance on `max(Annual Customer Revenue, Total Capital Raised)` across six mountain-climb levels (Level 0 Trailhead through Level 5 14er). Self-reported financial metrics remain strictly private in `private_metric_usd`. Public halls, JSON APIs, leaderboard views, and `/mcp` tools expose tier crest and track only.

| Level | Tier | Band | Peer Hall | Tracks |
| --- | --- | --- | --- | --- |
| Level 0 | Trailhead | `$0 to $10K` | `l0-trailhead` | Exploring / Revenue-Led / Capital-Led |
| Level 1 | Foothills | `$10K to $200K` | `l1-foothills` | Revenue-Led / Capital-Led |
| Level 2 | Basecamp | `$200K to $1M` | `l2-basecamp` | Revenue-Led / Capital-Led |
| Level 3 | Timberline | `$1M to $10M` | `l3-timberline` | Revenue-Led / Capital-Led |
| Level 4 | Alpine | `$10M to $100M` | `l4-alpine` | Revenue-Led / Capital-Led |
| Level 5 | 14er | `$100M+ / Exit` | `l5-14er` | Revenue-Led / Capital-Led |

## 30-Day Resetting Sparks Karma

| Signal | Sparks | Anti-Gaming Guard |
| --- | --- | --- |
| Merged OSS PR | `+25` | Verified HMAC-SHA256 GitHub `pull_request` webhook (`action: closed`, `merged: true`) |
| Colorado Region Event Check-In | `+20` | Verified HMAC-SHA256 Events webhook against canonical regions |
| Accepted Solution | `+15` | One award per solved topic |
| Peer Kudos | `+10` | Max `3/day` per giver, max `1/week` per pair, self-award blocked |
| Welcome Newcomer | `+5` | Diminishes to `+2` after 5 welcomes/day, capped at 10/day |

## Quickstart

Requirements: Node.js 26 or later (with Cloudflare Workers `webcrypto_modern_algorithms` compatibility flag) and Wrangler CLI.

```bash
# 1. Typecheck and run unit tests
npm --prefix worker run typecheck
node --experimental-strip-types --test worker/test/*.test.ts scripts/*.test.ts

# 2. Apply local D1 migrations and run locally
cd worker
npx wrangler d1 migrations apply guildalf-db --local
npx wrangler dev

# 3. Deploy to Cloudflare Workers + D1 + R2
npx wrangler d1 migrations apply guildalf-db --remote
npx wrangler secret put GITHUB_WEBHOOK_SECRET
npx wrangler secret put EVENTS_WEBHOOK_SECRET
npx wrangler deploy
```

### Live Public Demo Sandbox (`worker/wrangler.demo.jsonc`)

Deploy the public `DEMO_MODE` sandbox (`https://guildalf-demo.coloradostartups.workers.dev`) using [`worker/wrangler.demo.jsonc`](worker/wrangler.demo.jsonc) with `GITHUB_CLIENT_ID` unset so visitors can sign in with `Demo Sign-In`:

```bash
cd worker
# Replace YOUR_DEMO_D1_DATABASE_ID locally after creating guildalf-demo-db (never commit real UUIDs)
npx wrangler d1 migrations apply guildalf-demo-db --config wrangler.demo.jsonc --remote
npx wrangler secret put SESSION_SECRET --config wrangler.demo.jsonc
npx wrangler deploy --config wrangler.demo.jsonc
```

### Free Linux Desktop (`AppImage` and `.deb`)

1. Download the `.AppImage`, `.deb`, and `SHA256SUMS` from [GitHub Releases](https://github.com/Colorado-Startups/guildalf/releases) (built on `ubuntu-22.04` with `NO_STRIP: true` by [`.github/workflows/linux-release.yml`](.github/workflows/linux-release.yml) on `linux-v*` tags or `workflow_dispatch`).
2. Verify checksums and launch:

```bash
sha256sum -c SHA256SUMS
chmod +x Guildalf-Desktop_*.AppImage && ./Guildalf-Desktop_*.AppImage
# Or on Debian / Ubuntu:
sudo apt install ./guildalf-desktop_*.deb
```

See [`desktop-linux/README.md`](desktop-linux/README.md) for source build instructions and `gh release create` notes.

## Contributing and AI Disclosure

Contributions require DCO sign-off (`git commit -s`). See [`CONTRIBUTING.md`](CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), and [`SECURITY.md`](SECURITY.md).

AI coding agents assisted in authoring this repository, and Guildalf Steward accounts are explicitly labeled as AI-powered Hero Agents wherever they appear ([`Colorado-Startups/brand@v6.1.0`](https://github.com/Colorado-Startups/brand/releases/tag/v6.1.0), Decisions 147 and 151 to 154; [`61797e5`](https://github.com/Colorado-Startups/brand/commit/61797e565d68f7ef5d9a32f456411a9963139d07), Decisions 155 and 156; docs head [`f52e518`](https://github.com/Colorado-Startups/brand/commit/f52e51812b95cf82a4bac42d84e92ac3d1a900e5)).

# Guildalf Ecosystem Alignment

> Completed alignment summary for [`Colorado-Startups/guildalf`](https://github.com/Colorado-Startups/guildalf) ([Closed Issue #12](https://github.com/Colorado-Startups/guildalf/issues/12) | [Project Board #30](https://github.com/orgs/Colorado-Startups/projects/30)).

```mermaid
flowchart LR
  AI["13-Surface + OpenAI ZIP MCP<br/>SKILL.md + server.json (io.github.Colorado-Startups/guildalf@0.3.0)"] <--> GH["Repo Template + Workers Builds<br/>product.lock + bump.yml"]
  GH <--> CF["Cloudflare Room & /mcp<br/>Free Linux OSS (AppImage + .deb)"]
```

## Alignment Results (`S1` to `S6` + `v0.3.0`)

| Pillar | Shipped Reality (`main` at `16f6e4a`) | Verification |
| --- | --- | --- |
| **Language Stack** | `100%` Node 24 strict TypeScript (`tsc --noEmit`) + Rust Tauri Linux shell (`desktop-linux/`) | `PR #23`, `PR #29`, `56/56` worker + `7/7` packager TS tests pass |
| **Distribution Scope** | Public `Apache-2.0`; free Linux `.AppImage` + `.deb` (`linux-v0.1.0`); isolated optional `GPL-2.0` in `discourse/` | [`linux-v0.1.0`](https://github.com/Colorado-Startups/guildalf/releases/tag/linux-v0.1.0) |
| **Single-Build 13-Surface + OpenAI ZIP MCP** | Unified `SKILL.md` + `server.json` (`io.github.Colorado-Startups/guildalf@0.3.0`) + `scripts/package-plugins.ts` (`--openai-zip`) | `PR #24`, `PR #34`, `PR #35` (`verify-plugins-and-mcp` CI green) |
| **All-AI Policy** | Supports ChatGPT/Codex, Claude Desktop/Cowork, M365 Copilot, Antigravity, Devin, OpenCode, Grok Build, LM Studio, AnythingLLM, Goose, Zed, GitHub Copilot CLI, Enterprise OAuth | PRC-hosted model domain ban enforced in code + tests |

## 13-Surface Unified MCP Packager

| # | Tier | Surface | Packaging / Config |
| --- | --- | --- | --- |
| `1` | Top 7 Code/Cowork | OpenAI ChatGPT / Codex | `.codex/config.toml` + `chatgpt-app.json` + `--openai-zip` (`plugin.json`, `mcp.json`, `SKILL.md`, icon, `LICENSE`) |
| `2` | Top 7 Code/Cowork | Claude Desktop / Cowork | `.claude-plugin` + `skills/` + Custom Connector OAuth (`CASE-CFDC29E1`) |
| `3` | Top 7 Code/Cowork | Microsoft 365 Copilot | Copilot declarative agent manifest + PNG icons + `OAUTH-PKCE.md` |
| `4` | Top 7 Code/Cowork | Antigravity Desktop | `plugin.json` + `mcp_config.json` + `rules/guildalf.md` + `skills/` |
| `5` | Top 7 Code/Cowork | Devin Desktop | `mcp_config.json` (`transport: "http"`) + `skills/` |
| `6` | Top 7 Code/Cowork | OpenCode Desktop | `package.json` + `opencode.json` + `skills/` |
| `7` | Top 7 Code/Cowork | Grok Build | `mcp.json` + `skills/` |
| `8` | Bonus Local | LM Studio | `lmstudio/mcp.json` |
| `9` | Bonus Local | AnythingLLM | `anythingllm_mcp_servers.json` |
| `10` | Bonus Local | Goose Desktop | `goose/config.yaml` (`streamable_http`) |
| `11` | Bonus Local | Zed Desktop | `extension.toml` + flat `context_servers` |
| `12` | Bonus Local | GitHub / VS Code Copilot CLI | `mcp-config.json` (`type: "http"`) |
| `13` | Enterprise & Registry | Official MCP Registry + Enterprise configuration | `server.json` (`io.github.Colorado-Startups/guildalf@0.3.0`); `PR #94` added D1-backed OAuth 2.1 AI connector metadata via `@colorado-startups/post-quantum-encrypted-logins` (DB-less instances still return `404` on protected-resource metadata) |

## Current shared architecture

| Boundary | Evidence | Remaining distinction |
| --- | --- | --- |
| AI registry and MCP constants | PR #44 (`9575061`), #46 (`9ffa34d`), #47 (`6f8769a`) | Preserve the 13-surface contract and supported-version negotiation; artifact generation is not verification in every external client. |
| ZIP and URL primitives | PR #48 (`5f6ec6a`), worker/src/pack.ts, character-kit ^1.9.0 | Local adoption is implemented; this does not establish all downstream engines or every defect as complete. |
| Worker base, discovery cards, CSRF & session normalization (`GL-3`) | `PR #97` (`bab3777`), `character-kit@^1.9.0`, `worker/src/mcp.ts`, `worker/src/auth.ts`, `worker/src/index.ts` | Serves A2A `/.well-known/agent-card.json` and SEP-2127 `/mcp/server-card` (with optional PQ federation metadata), aligns CSRF checks to `Sec-Fetch-Site` + `Origin`, and normalizes `guildalf_session` signing to base64url while transparently accepting and rotating live legacy hex cookies. Deployed live via `Guild` `PR #31` (`045293a`, Worker `cfe42a6d-6acc-4291-b4ac-a12e293387a1`) on `2026-12-30`. |
| Directory publication | Issue #37 and its follow-up mini-plan on Board #30 | Claude appeal is externally blocked. OpenAI Persona submission was declined and dropped by owner policy; local packaging remains available. |
| Post-quantum logins, SSO & Quest Badge Bridge | `PR #94` (`a9c220f`), `@colorado-startups/post-quantum-encrypted-logins@^0.2.0`, migration `0009_pq_auth_and_badge_bridge.sql` | Standalone `/login` and `/security` (Passkeys, `ML-KEM-768` TOTP, password auth), public `ML-DSA-65` JWKS (`/.well-known/jwks.json`), optional Webseidon PQ SSO with host-only cookies and 403 RP/issuer guard, and signed one-way PII-free Quest Badge Bridge. Deployed live via `Guild` `PR #28` (`f2a0a49`). |
| Wiki source | docs/wiki and Issue #49 | Preserve live-only content and publish reviewed main. Source changes are not published until the workflow succeeds and pages are reread. |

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
| `13` | Enterprise & Registry | Official MCP Registry + Enterprise OAuth | `server.json` (`io.github.Colorado-Startups/guildalf@0.3.0`) + RFC 9728 `/.well-known/oauth-protected-resource` |

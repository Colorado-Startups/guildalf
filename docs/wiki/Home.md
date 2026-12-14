# Guildalf (`Colorado-Startups/guildalf`)

Open-source (`Apache-2.0`) gamified founder community platform built inside three ecosystems (**GitHub + Cloudflare Edge + AI Desktop MCP**), with a free Linux desktop app and an isolated optional Discourse Adventure (`GPL-2.0` isolated inside `discourse/`).

**Live Open Demo:** [`https://guildalf-demo.coloradostartups.workers.dev`](https://guildalf-demo.coloradostartups.workers.dev) | **Colorado Dogfood Guild:** [`https://guild.coloradostartups.org`](https://guild.coloradostartups.org) | **Linux Releases:** [`linux-v0.1.0`](https://github.com/Colorado-Startups/guildalf/releases/tag/linux-v0.1.0) | **Board:** [Board `#30`](https://github.com/orgs/Colorado-Startups/projects/30)

## Architecture

```mermaid
flowchart LR
  OSS["Linux Desktop OSS (.AppImage / .deb)"] --> MCP["13-Surface + OpenAI ZIP Packager + server.json"]
  GH["GitHub Webhooks (+25 Sparks)"] --> W["Cloudflare Worker (100% Node 24 TS)"]
  W --> D1["Cloudflare D1 (0001 to 0003 + FTS5)"]
  W --> R2["Optional R2 Media (PNG/JPEG/WebP)"]
  EM["Subdomain Email Routing (postal-mime)"] --> W
  DISC["Optional Discourse Bridge (GPL-2.0 Isolated)"] --> W
  W --> AI["Streamable HTTP /mcp (7 Tools) + RFC 9728 Metadata"]
```

## Progression, Sparks, Trophies & Shared Adventures

| Tier | Name | Milestone Band | Peer Hall | Public Display |
| --- | --- | --- | --- | --- |
| `L0` | Trailhead | `$0 to $10K` | `l0-trailhead` | Tier crest only |
| `L1` | Foothills | `$10K to $200K` | `l1-foothills` | Tier crest only |
| `L2` | Basecamp | `$200K to $1M` | `l2-basecamp` | Tier crest only |
| `L3` | Timberline | `$1M to $10M` | `l3-timberline` | Tier crest only |
| `L4` | Alpine | `$10M to $100M` | `l4-alpine` | Tier crest only |
| `L5` | 14er | `$100M+ / Exit` | `l5-14er` | Tier crest only |

| Mechanic | Specification | Guardrails |
| --- | --- | --- |
| **30d / 90d Sparks** | `+25` Merged PR, `+20` Event, `+15` Solution, `+10` Kudos, `+5`/`+2` Welcome | HMAC-SHA256 webhooks, atomic D1 pair/daily/solution caps |
| **Stage-Down Mentor** | `1.5x` Sparks boost helping earlier-stage halls | Atomic server-side stage check |
| **Streak Forger & Renown** | Permanent lifetime `Renown` + `1 Grace Shield / 30d` | Prevents streak burn on busy launch weeks |
| **8 Founder Trophies** | `First Spark`, `Trailhead Guide`, `Summit Scout`, `Raid Finisher`, `Bounty Hunter`, `Forged Streak`, `Demo Trailblazer`, `14er Steward` | Earned by real verified events |
| **Summit Raids & Bounties** | Shared cohort goals + atomic single-winner bounties | Per-member raid cap `5`, `ends_at` expiry checks |

## Releases, Directories & Issue Tracking

| Surface | Status / Link |
| --- | --- |
| **Official MCP Registry** | Live: `io.github.Colorado-Startups/guildalf@0.3.0` (`active`, `.github/workflows/mcp-registry.yml`) |
| **OpenAI Agent Plugins ZIP** | `node scripts/package-plugins.ts --openai-zip` -> `guildalf-openai-plugin.zip` (`5` positive + `3` negative review cases covering `7` tools) |
| **Claude Connectors Directory** | Appeal `CASE-CFDC29E1` submitted (`Pending` reviewer response) |
| **Free Linux Desktop (`ubuntu-22.04`)** | [`linux-v0.1.0`](https://github.com/Colorado-Startups/guildalf/releases/tag/linux-v0.1.0) (`.AppImage`, `.deb`, `SHA256SUMS`) |
| **Public Demo Sandbox** | [`https://guildalf-demo.coloradostartups.workers.dev`](https://guildalf-demo.coloradostartups.workers.dev) (`DEMO_MODE="true"`, `100/100` Lighthouse) |
| **Dogfood Guild Forum** | [`https://guild.coloradostartups.org`](https://guild.coloradostartups.org) (`301` from `community.coloradostartups.org`) |
| **Remote `/mcp` & RFC 9728** | `/mcp` (`7` annotated read-only tools) + `/.well-known/oauth-protected-resource` |
| **Project Board `#30`** | [Colorado-Startups Project `#30`](https://github.com/orgs/Colorado-Startups/projects/30) (prioritized `P0` -> `P1` -> `Done`) · [Agent Handoff](Agent-Handoff) |
| **Open Issues** | [`#5`](https://github.com/Colorado-Startups/guildalf/issues/5) (`P0`, GitHub OAuth secret `App 4106977`) · [`#37`](https://github.com/Colorado-Startups/guildalf/issues/37) (`P1`, OpenAI ZIP & Claude `CASE-CFDC29E1`) |
| **Completed Milestones** | `#12`, `#13`-`#16`, `#32`, `#38` (`PR #23`-`#36`) |

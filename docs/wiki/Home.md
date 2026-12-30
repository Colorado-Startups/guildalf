# Guildalf (`Colorado-Startups/guildalf`)

Open-source (`Apache-2.0`) AI-powered **Hero Agent** (gamified founder community platform; [`Colorado-Startups/brand@v6.1.0`](https://github.com/Colorado-Startups/brand/releases/tag/v6.1.0), Decisions 147 and 151 to 154; [`61797e5`](https://github.com/Colorado-Startups/brand/commit/61797e565d68f7ef5d9a32f456411a9963139d07), Decisions 155 and 156; docs head [`f52e518`](https://github.com/Colorado-Startups/brand/commit/f52e51812b95cf82a4bac42d84e92ac3d1a900e5)) built inside three ecosystems (**GitHub + Cloudflare Edge + AI Desktop MCP**), with a free Linux desktop app and an isolated optional Discourse Adventure (`GPL-2.0` isolated inside `discourse/`).

**Live Open Demo:** [`https://guildalf-demo.coloradostartups.workers.dev`](https://guildalf-demo.coloradostartups.workers.dev) | **Colorado Dogfood Guild:** [`https://guild.coloradostartups.org`](https://guild.coloradostartups.org) | **Linux Releases:** [`linux-v0.1.0`](https://github.com/Colorado-Startups/guildalf/releases/tag/linux-v0.1.0) | **Board:** [Board `#30`](https://github.com/orgs/Colorado-Startups/projects/30)

## Architecture

```mermaid
flowchart LR
  OSS["Linux Desktop OSS (.AppImage / .deb)"] --> MCP["13-Surface + OpenAI ZIP Packager + server.json"]
  GH["GitHub Webhooks (+25 Sparks)"] --> W["Cloudflare Worker (Node 26 TypeScript + webcrypto_modern_algorithms)"]
  W --> D1["Cloudflare D1 (Migrations + FTS5)"]
  W --> R2["Optional R2 Media (PNG/JPEG/WebP)"]
  EM["Subdomain Email Routing (postal-mime)"] --> W
  DISC["Optional Discourse Bridge (GPL-2.0 Isolated)"] --> W
  W --> AI["Streamable HTTP /mcp (7 Read-Only Tools)"]
```

## Progression, Sparks, Trophies & Shared Adventures

| Level | Name | Milestone Band | Peer Hall | Public Display |
| --- | --- | --- | --- | --- |
| Level 0 | Trailhead | `$0 to $10K` | `l0-trailhead` | Tier crest only |
| Level 1 | Foothills | `$10K to $200K` | `l1-foothills` | Tier crest only |
| Level 2 | Basecamp | `$200K to $1M` | `l2-basecamp` | Tier crest only |
| Level 3 | Timberline | `$1M to $10M` | `l3-timberline` | Tier crest only |
| Level 4 | Alpine | `$10M to $100M` | `l4-alpine` | Tier crest only |
| Level 5 | 14er | `$100M+ / Exit` | `l5-14er` | Tier crest only |

| Mechanic | Specification | Guardrails |
| --- | --- | --- |
| **30d / 90d Sparks** | `+25` Merged PR, `+20` Event, `+15` Solution, `+10` Kudos, `+5`/`+2` Welcome | HMAC-SHA256 webhooks, D1 pair/daily/solution caps; failure recovery requires separate regression proof |
| **Stage-Down Mentor** | `1.5x` Sparks boost helping earlier-stage halls | Server-side stage check |
| **Streak Forger & Renown** | Permanent lifetime `Renown` + `1 Grace Shield / 30d` | Preserves a limited missed-week allowance |
| **8 Founder Trophies** | `Pathfinder`, `First Spark`, `Open Source Smith`, `Trail Guide`, `Region Champion`, `Streak Forger`, `Cross-Region Ally`, `Guild Architect` | Canonical names from worker/src/gamification.ts |
| **Summit Raids & Bounties** | Shared cohort goals and single-winner bounties | Contribution caps and expiry checks; a happy-path test is not failure-injection evidence |

## Releases, Directories & Issue Tracking

| Surface | Status / Link |
| --- | --- |
| **Official MCP Registry** | Publication recorded for `io.github.Colorado-Startups/guildalf@0.3.0`; server.json and .github/workflows/mcp-registry.yml own the manifest/publication contract |
| **OpenAI Agent Plugins ZIP** | `node scripts/package-plugins.ts --openai-zip` generates a local ZIP. Directory submission was declined and dropped by owner policy; no Persona verification is pending. |
| **Claude Connectors Directory** | Appeal `CASE-CFDC29E1`; last Issue #37 audit reports Needs changes and an external response blocker, not approval |
| **Free Linux Desktop** | Historical [`linux-v0.1.0`](https://github.com/Colorado-Startups/guildalf/releases/tag/linux-v0.1.0) assets: `.AppImage`, `.deb`, `SHA256SUMS`; validate downloaded names/checksums before claiming a new release |
| **Public Demo Sandbox** | [`https://guildalf-demo.coloradostartups.workers.dev`](https://guildalf-demo.coloradostartups.workers.dev), configured for `DEMO_MODE=true`; historical Lighthouse results are not a current audit |
| **Dogfood Guild Forum** | [`https://guild.coloradostartups.org`](https://guild.coloradostartups.org), legacy community.coloradostartups.org redirects there |
| **Remote MCP & OAuth 2.1** | `/mcp` has seven annotated read-only tools plus A2A `/.well-known/agent-card.json` (`a2a/1.0`) and SEP-2127 `/mcp/server-card` discovery via `@colorado-startups/character-kit@^1.9.0`. D1-backed instances mount `@colorado-startups/post-quantum-encrypted-logins` OAuth 2.1 AI connector metadata at `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource`; DB-less read-only instances return `404` on protected-resource metadata. |
| **Auth & PQ Security (`GL-1`)** | `@colorado-startups/post-quantum-encrypted-logins@^0.2.0` (`PR #94`, `a9c220f`, deployed live via `Guild` `PR #28`, `f2a0a49` on `2026-12-30`): standalone `/login` and `/security` with WebAuthn L3 Passkeys, `ML-KEM-768` encrypted TOTP, password auth, public `ML-DSA-65` JWKS (`/.well-known/jwks.json`), optional Webseidon PQ SSO (strict Guild/website auth isolation, host-only cookies, 403 RP/issuer guard), signed one-way PII-free Quest Badge Bridge, and D1 migration `0009_pq_auth_and_badge_bridge.sql`. |
| **Discovery Cards, CSRF & Cookie Normalization (`GL-3`)** | `@colorado-startups/character-kit@^1.9.0` (`PR #97`, `bab3777`, deployed live via `Guild` `PR #31`, `045293a`, Worker `cfe42a6d-6acc-4291-b4ac-a12e293387a1` on `2026-12-30`): serves A2A `/.well-known/agent-card.json` and SEP-2127 `/mcp/server-card` (with optional PQ federation metadata), aligns CSRF checks to `Sec-Fetch-Site` + `Origin`, and normalizes `guildalf_session` signing to base64url while transparently accepting and rotating live legacy hex cookies. |
| **Project Board #30** | [Session-sized mini-plans](https://github.com/orgs/Colorado-Startups/projects/30) and [Agent Handoff](Agent-Handoff); defects remain [Issues](https://github.com/Colorado-Startups/guildalf/issues) |
| **OAuth activation** | Issue #5 is closed with deployment and OAuth-start evidence. Do not repeat completed owner secret generation or infer a complete founder session from the start redirect. |
| **Implementation evidence** | #12, #13-#16, #32 and #38 link earlier milestones; PR #46 aligned kit-backed clients; PR #47 unified dual-spec 2026-07-28, supportedVersions and legacy /mcp negotiation while ignoring Tauri build output; PR #48 shared ZIP/URL primitives. Residual defects remain independently trackable. |
| **Wiki source and publication** | docs/wiki is reviewed source; Issue #49 tracks stale-source and publication safety. A source PR is not proof the live wiki has changed. |

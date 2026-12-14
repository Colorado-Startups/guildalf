# Agent Handoff (`Colorado-Startups/guildalf`)

Visual pickup map for autonomous sessions resuming work on [`Colorado-Startups/guildalf`](https://github.com/Colorado-Startups/guildalf).

```mermaid
flowchart LR
  READ["1. Read Home + Board #30 + Open Issues"] --> PICK["2. Pick Highest Priority Unblocked Item (P0 -> P1)"]
  PICK --> TEST["3. Run Local TS Tests & --check (<30s)"]
  TEST --> PR["4. Signed PR + Independent pr-reviewer + CI -> Squash Merge"]
  PR --> SYNC["5. Bump guild/product.lock & Sync Wiki/Board"]
```

## Prioritized Queue ([Project Board `#30`](https://github.com/orgs/Colorado-Startups/projects/30) | [Issues](https://github.com/Colorado-Startups/guildalf/issues))

| Priority | Issue | Status | Owner / Agent Scope |
| --- | --- | --- | --- |
| `P0` | [`#5`](https://github.com/Colorado-Startups/guildalf/issues/5) Configure GitHub OAuth secret (`App 4106977`) & webhook secrets | `In Progress` | **Owner Gate**: generate `GITHUB_CLIENT_SECRET` + run `wrangler secret put` |
| `P1` | [`#37`](https://github.com/Colorado-Startups/guildalf/issues/37) OpenAI Agent Plugins ZIP submission & Claude `CASE-CFDC29E1` | `In Progress` | **Owner + Agent**: upload `--openai-zip` bundle once Persona clears; watch Claude Gmail |
| `P2` | [`#38`](https://github.com/Colorado-Startups/guildalf/issues/38) Official MCP Registry `v0.3.0`, `7` tool annotations, `--openai-zip` (`PR #34`-`#35`) | `Done` (`Closed`) | Shipped (`io.github.Colorado-Startups/guildalf@0.3.0` active) |

## Verification & Packaging Commands

| Check | Command | Expected Output |
| --- | --- | --- |
| **Plugin Packager & OpenAI ZIP Check** | `node scripts/package-plugins.ts --check` | `status: "ok"`, `13` surfaces, `33` files |
| **Packager Tests** | `node --test scripts/package-plugins.test.ts` | `7/7` pass |
| **Emit OpenAI ZIP** | `node scripts/package-plugins.ts --out /tmp/guildalf-out --openai-zip` | `guildalf-openai-plugin.zip` (`PK\x03\x04`, `5` files) |
| **Worker Typecheck & Suite** | `npm --prefix worker run typecheck && npm --prefix worker test` | `0` TS errors, `56/56` pass |
| **Live Demo & Guild MCP** | `curl -sf https://guild.coloradostartups.org/health` | `200 OK` (`d1: true`, `r2: true`) |

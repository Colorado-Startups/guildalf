# Discourse Adventure License Scope

`Colorado-Startups/guildalf` keeps copyleft and permissive code strictly isolated across HTTP, webhook, and MCP process boundaries.

## Scope Table

| Path | License | Boundary Role | Canonical Text |
| --- | --- | --- | --- |
| `discourse/plugin/` | `GPL-2.0-or-later` | Optional Discourse Ruby plugin (`Engine`, `KarmaEngine`, serializers) loaded inside upstream Discourse core | [`LICENSES/GPL-2.0.txt`](../LICENSES/GPL-2.0.txt) |
| `discourse/theme-component/` | `GPL-2.0-or-later` | Optional Discourse Glimmer `.gjs` Character HUD and SCSS loaded in Discourse frontend | [`LICENSES/GPL-2.0.txt`](../LICENSES/GPL-2.0.txt) |
| `discourse/generate-app-yml.ts` | `Apache-2.0` | Standalone Node 24 TypeScript generator emitting `discourse_docker` `app.yml` and `@discourse/mcp` JSON config | [`LICENSE`](../LICENSE) |
| `discourse/package.json` | `Apache-2.0` (manifest) | Zero-dependency ESM package marker so Node 24 and TypeScript typecheck `discourse/generate-app-yml.ts` cleanly | [`LICENSE`](../LICENSE) |
| `worker/src/discourse-bridge.ts` | `Apache-2.0` | Cloudflare Worker HTTP webhook handler verifying `X-Discourse-Event-Signature` and recording Sparks in D1 | [`LICENSE`](../LICENSE) |
| `worker/`, `blueprints/`, `scripts/`, `skills/` | `Apache-2.0` | Core Cloudflare-native Worker, D1 schema, MCP server, and declarative blueprints | [`LICENSE`](../LICENSE) |

## Process and Protocol Boundary

```mermaid
flowchart LR
  subgraph GPL["Optional Discourse Container (GPL-2.0-or-later)"]
    P["discourse/plugin/ (Ruby Engine)"]
    T["discourse/theme-component/ (Glimmer HUD)"]
  end

  subgraph APACHE["Guildalf Core Edge & CLI (Apache-2.0)"]
    G["discourse/generate-app-yml.ts (Config Generator)"]
    W["worker/src/discourse-bridge.ts (POST /webhooks/discourse)"]
    D1["Cloudflare D1 (Sparks Ledger)"]
  end

  G -. "Emits YAML / @discourse/mcp JSON" .-> GPL
  P -- "HTTPS POST + X-Discourse-Event-Signature (HMAC-SHA256)" --> W
  W --> D1
```

## Isolation Rules

1. `GPL-2.0-or-later` applies **strictly** to `discourse/plugin/` and `discourse/theme-component/`, ensuring compatibility with upstream Discourse (licensed under `GPL-2.0`).
2. `discourse/generate-app-yml.ts` and `worker/src/discourse-bridge.ts` remain `Apache-2.0` and never require, link against, or import Discourse Ruby or Ember modules.
3. All runtime exchange between the optional Discourse instance and the Guildalf Worker crosses standard network boundaries: signed HTTPS webhooks (`topic_solved`, `user_badge_granted`, `post_created`) and `@discourse/mcp` over HTTPS.
4. Neither boundary exposes `private_metric_usd` in public payloads, serializers, or logs.

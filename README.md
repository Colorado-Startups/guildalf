# Communitas

Open-source gamified community layer for upstream Discourse, Cloudflare Edge, and official Discourse MCP. Built by Colorado Startups with zero forks of Discourse core.

## Architecture

```mermaid
flowchart LR
  subgraph Edge["Cloudflare Edge"]
    TUN["Cloudflare Tunnel"]
    R2["Cloudflare R2 (S3, region: auto)"]
    EMAIL["Cloudflare Email Routing"]
    WORKER["Cloudflare Worker Bridge (/health, /mcp, /webhooks/*)"]
  end

  subgraph VPS["Hybrid Flat-Rate VPS (Upstream discourse_docker)"]
    DISC["Discourse Core (No Core Fork)"]
    VALKEY["Valkey Cache"]
    PG["PostgreSQL + pgvector"]
    PLUG["plugin/ (L0-L5 Group Sync + Karma Engine)"]
    HUD["theme-component/ (Top Character HUD Strip)"]
    MCP["Official Discourse MCP (/mcp)"]
  end

  subgraph Clients["Allowed AI Clients and Open-Weight Models"]
    AI["Gemini, Claude, M365 Copilot, Antigravity, OpenCode, Goose, Zed"]
    OW["Workers AI (Qwen3, Llama Guard 3, GLM-4.7-Flash), Ollama, Hugging Face"]
  end

  TUN --> DISC
  DISC --> VALKEY
  DISC --> PG
  DISC --> R2
  EMAIL --> DISC
  PLUG --> DISC
  HUD --> DISC
  WORKER -->|"HMAC-verified score_events.json"| DISC
  MCP --> AI
  DISC --> OW
```

## Capabilities and Targets

| Layer | Component | What It Ships | License |
| --- | --- | --- | --- |
| Declarative config | [`blueprints/communitas.yaml`](blueprints/communitas.yaml) | 6 `L0`-`L5` tiers (`Trailhead` to `14er`), 6 Colorado regions, 30-day Sparks Karma weights, anti-gaming caps, R2/Tunnel/Email Routing placeholders, open-weight AI settings | Apache-2.0 |
| Config generator | [`scripts/generate-app-yml.mjs`](scripts/generate-app-yml.mjs) | Zero-dependency Node ESM generator building `app.yml` for upstream `discourse_docker` with Valkey, `pgvector`, R2 `region: auto`, and official Discourse MCP | Apache-2.0 |
| Discourse plugin | [`plugin/`](plugin/plugin.rb) | `L0`-`L5` Discourse group sync, private-dollar protection (tier-only public JSON), peer Kudos anti-gaming caps, and `/communitas/score-event` bridge into Discourse Gamification | GPL-2.0 |
| Theme HUD | [`theme-component/`](theme-component/about.json) | Top Character HUD strip showing Tier badge, Revenue-Led or Capital-Led crest, 30-day Sparks Karma, Home Region, Region Games link, and hide/opt-out toggle | GPL-2.0 |
| Edge Worker | [`worker/`](worker/src/index.ts) | Cloudflare Worker for `/health`, `/mcp` metadata card, GitHub merged-PR webhook (`+25` Sparks), and Luma/Events region check-in webhook (`+20` Sparks) | Apache-2.0 |
| CI checks | [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | Automated `node:test` verification for blueprint generation and Worker routes plus repository prose lint | Apache-2.0 |

## Founder Tiers and Privacy

Communitas tracks founder progression across six mountain-climb tiers (`L0` Trailhead through `L5` 14er) on two tracks: **Revenue-Led** and **Capital-Led**. Self-attested dollar figures stay strictly private inside a server-only user custom field. Public endpoints, serializers, and the Character HUD expose only the tier label, track crest, 30-day Sparks Karma, and home region.

| Code | Tier | Discourse Group | Track Options |
| --- | --- | --- | --- |
| `L0` | Trailhead | `communitas_l0_trailhead` | Exploring |
| `L1` | Basecamp | `communitas_l1_basecamp` | Revenue-Led or Capital-Led |
| `L2` | Timberline | `communitas_l2_timberline` | Revenue-Led or Capital-Led |
| `L3` | Ridgeline | `communitas_l3_ridgeline` | Revenue-Led or Capital-Led |
| `L4` | Summit | `communitas_l4_summit` | Revenue-Led or Capital-Led |
| `L5` | 14er | `communitas_l5_14er` | Revenue-Led or Capital-Led |

## 30-Day Resetting Sparks Karma

Sparks reset on a rolling 30-day window so newer contributors can rise alongside long-standing members.

| Signal | Sparks | Anti-Gaming Guard |
| --- | --- | --- |
| Accepted Solution | `+15` | One award per accepted topic solution |
| Peer Kudos | `+10` | Max `3/day` per giver, max `1/week` per giver-receiver pair, self-award blocked |
| Region Event Check-In | `+20` | Verified HMAC webhook from Luma or Events against canonical Colorado regions |
| Merged OSS PR | `+25` | Verified GitHub `pull_request` webhook (`action: closed`, `merged: true`) |
| Welcome Newcomer | `+5` | Diminishes to `+2` after 5 welcomes per day, capped at 10 per day |

## Zero Core Fork Design

Communitas never forks Discourse core. Every installation runs upstream `discourse_docker` with standard templates (`postgres.template.yml`, Valkey cache, `web.template.yml`, `cloudflare.template.yml`) and installs `plugin/` alongside upstream `discourse-gamification` and `discourse-ai` through `after_code` hooks generated from [`blueprints/communitas.yaml`](blueprints/communitas.yaml). Security patches from upstream Discourse apply directly with standard container rebuilds.

## Quickstart

Requirements: Node.js 24 or later (zero external npm packages required for generator and unit tests).

```bash
# 1. Run all unit tests locally
node --test scripts/*.test.mjs worker/test/*.test.mjs

# 2. Generate a discourse_docker app.yml from the declarative blueprint
node scripts/generate-app-yml.mjs \
  --blueprint blueprints/communitas.yaml \
  --hostname forum.example.org \
  --output containers/app.yml

# 3. Configure Worker secrets via Wrangler (never commit secrets)
cd worker
wrangler secret put GITHUB_WEBHOOK_SECRET
wrangler secret put EVENTS_WEBHOOK_SECRET
wrangler secret put DISCOURSE_API_KEY
wrangler secret put DISCOURSE_API_USERNAME
wrangler deploy
```

## Licensing

- [`LICENSE`](LICENSE): **Apache-2.0** applies to `worker/`, `scripts/`, `blueprints/`, CI workflows, and documentation.
- [`LICENSES/GPL-2.0.txt`](LICENSES/GPL-2.0.txt): **GPL-2.0** applies to `plugin/` and `theme-component/` for full license compatibility with upstream Discourse.

## Contributing and AI Disclosure

Contributions are welcome under the Developer Certificate of Origin (`git commit -s`). See [`CONTRIBUTING.md`](CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), and [`SECURITY.md`](SECURITY.md).

AI coding agents assisted in authoring this repository, and the Communitas community keeper persona is an AI agent disclosed wherever it appears.

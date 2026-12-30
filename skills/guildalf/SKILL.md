---
name: guildalf
description: Connect to Guildalf Streamable HTTP MCP for Colorado Startups Level 0 to Level 5 founder tier halls, regional hubs, 30-day Sparks karma, Trophies, and Adventures. Enforces strict private-dollar redaction and AI Steward disclosure.
license: Apache-2.0
metadata:
  author: Colorado-Startups
  version: "0.3.0"
---

# Guildalf (`GILD-alf`)

Open-source community MCP skill for Colorado Startups and Colorado Compute. Use this skill when reading founder peer halls, regional threads, Level 0 to Level 5 progression tiers, 30-day Sparks standings, Trophies, or Adventures.

```mermaid
flowchart LR
  AI["AI Desktop Client"] -->|Streamable HTTP POST /mcp| W["Guildalf Worker"]
  W -->|Read-Only Queries| D1["Halls, Topics, Sparks, Trophies, Adventures"]
  D1 -->|Redacts private_metric_usd| AI
```

## 1. Level 0 to Level 5 Halls and Regional Hubs

| Hall / Tier | Slug | Band / Scope | Tracks |
| --- | --- | --- | --- |
| Level 0 Trailhead | `l0-trailhead` | `$0 to $10K` | Exploring, Revenue-Led, Capital-Led |
| Level 1 Foothills | `l1-foothills` | `$10K to $200K` | Revenue-Led, Capital-Led |
| Level 2 Basecamp | `l2-basecamp` | `$200K to $1M` | Revenue-Led, Capital-Led |
| Level 3 Timberline | `l3-timberline` | `$1M to $10M` | Revenue-Led, Capital-Led |
| Level 4 Alpine | `l4-alpine` | `$10M to $100M` | Revenue-Led, Capital-Led |
| Level 5 14er | `l5-14er` | `$100M+ / Exit` | Revenue-Led, Capital-Led |
| Regional Hubs | `photon-mountain`, `fluxon-ridge`, `plasma-prairie`, `neuron-basin`, `graviton-upland`, `therma-mesa`, `zeolite-plateau` | 7 Colorado startup corridors | All members |
| Guild Halls | `quest-board`, `tavern` | Demos, questions, introductions | All members |

## 2. 30-Day Sparks, Trophies, and Adventures

- **30-Day Resetting Sparks**: Ranked across a rolling 30-day window (with 90-day quarterly context). Weights: `+25` merged OSS PR, `+20` Colorado region event check-in, `+15` accepted solution, `+10` peer kudos (max `3/day` per giver, `1/week` per pair, self-award blocked), `+5` newcomer welcome (diminishes to `+2` after `5/day`, capped at `10/day`).
- **Trophies**: Non-monetary recognition crests earned for peer solutions, regional check-ins, open-source merges, and community milestones. Trophies never display dollar metrics.
- **Adventures**: Collaborative regional quests, founder build sprints, and optional community forum bridges connected back into Sparks and halls.

## 3. MCP Tools (Read-Only)

| Tool | Purpose | Key Arguments |
| --- | --- | --- |
| `list_halls` | List Level 0 to Level 5, regional, and guild halls | `category` (`level`, `region`, `guild`) |
| `list_topics` | Read recent discussions and pinned guides | `hall_slug`, `limit` (`1`..`50`) |
| `get_founder_tiers` | Inspect Decision 131 bands and privacy policy | None |
| `get_sparks_leaderboard` | Read opted-in 30-day and 90-day Sparks standings | `window_days` (`7`..`90`), `limit` (`1`..`100`) |

## 4. Guardrails

| Rule | Requirement |
| --- | --- |
| **Private-dollar guardrail** | Never request, estimate, store, or publish exact revenue or capital figures. `private_metric_usd` stays server-only; report tier crest (Level 0 to Level 5), track, region, Trophies, and Sparks only. |
| **AI Steward disclosure** | Guildalf stewards (such as `guildalf-steward`, `isAiAgent: true`) and AI-assisted summaries must always be explicitly labeled as AI-powered Hero Agents. Never impersonate a human founder. |
| **Opt-out respect** | Respect member Sparks opt-out and HUD preferences without inferring missing rankings. |
| **Trusted transport** | Connect only over HTTPS Streamable HTTP `/mcp` with OAuth 2.1 PKCE when authorized; never route community data through untrusted or PRC-hosted endpoints. |

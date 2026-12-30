# Agent Handoff (`Colorado-Startups/guildalf`)

| Start | Canonical work | Evidence gate |
| --- | --- | --- |
| [Board #30](https://github.com/orgs/Colorado-Startups/projects/30) and [Issues](https://github.com/Colorado-Startups/guildalf/issues) | One session-sized feature/refactor mini-plan or one bounded defect Issue | Read comments, dependencies and linked PR checks before deciding readiness |

## Queue and known state

| Work | State | Next action |
| --- | --- | --- |
| `GL-1` PQ encrypted logins, Webseidon SSO & Quest Badge Bridge (Board #30) | Done (`PR #94`, `a9c220f`; deployed live via `Guild` `PR #28`, `f2a0a49` on `2026-12-30` with migration `0009` applied) | Next queued P1 work: `Board #34 P1` Founders Guild isolation & `/founders/` quest handoff; `Board #30 P1` `GL-2` (multi-platform member community app builder) once `CK-4` and `PQ-7` land. |
| `GL-3` `character-kit` discovery cards, CSRF gate & cookie normalization (Board #30) | Done (`PR #97`, `bab3777`; deployed live via `Guild` `PR #31`, `045293a`, Worker `cfe42a6d-6acc-4291-b4ac-a12e293387a1` on `2026-12-30`) | Discovery-only A2A `agent-card.json` is live; track A2A task execution (`SendMessage`) separately if needed. |
| OAuth activation, Issue #5 | Closed; activation evidence is in the completion comment | Do not regenerate deployed secrets. OAuth-start redirect is not proof of a completed founder login. |
| Claude directory, closed/transferred source Issue #37 and Board #30 follow-up | External appeal CASE-CFDC29E1 remains blocked in the last recorded audit | Reconcile the next Anthropic response. Do not claim directory approval. |
| OpenAI directory submission | Declined and permanently dropped by owner policy | No Persona verification or personal-information submission. The local ZIP emitter is separate. |
| Registry/tool annotations/ZIP, Issue #38 | Historical implementation in PR #34 and #35 | Registry publication and local packager checks do not prove every external connector works. |
| Shared registry/protocol/ZIP adoption | PR #44, #46, #47 and #48 merged | Preserve legacy negotiation, loopback exceptions and 13-surface contracts. Track residual defects independently. |
| Region feed sync and embeddable hall section | Todo on Board #30 | Static city alignment in PR #40 did not implement automatic feed sync or an embed package. |
| Wiki publication, Issue #49 | Source/workflow fix requires review, merge and publication proof | Preserve all live-only page content. Do not close from a draft PR alone. |

## Verification and packaging

| Check | Command | Pass condition |
| --- | --- | --- |
| Worker | `npm --prefix worker run typecheck && npm --prefix worker test` | Zero type errors and all current tests pass; report actual counts. |
| Packager | `node --test scripts/package-plugins.test.ts && node scripts/package-plugins.ts --check` | Current artifact checks pass; do not hardcode historical file/test counts. |
| Wiki workflow regression | `node --test scripts/wiki-workflow.test.ts` | Reviewed main source and live-only-page refusal checks pass. |
| Optional ZIP output | `node scripts/package-plugins.ts --out /tmp/guildalf-out --openai-zip` | Inspect generated archive separately; generation does not submit it. |
| Desktop changes | Desktop TS/bundle parity and locked Rust tests | Run the affected gates when desktop source or manifests change. |
| Public health | `curl -sf https://guild.coloradostartups.org/health` | Health alone does not prove authenticated operations or the deployed source SHA. |

## Shipping discipline

| Stage | Required proof |
| --- | --- |
| Implemented and verified | Scoped diff plus relevant regression gates |
| Reviewed and merged | DCO-signed PR, required green CI and fresh cross-family review at exact head SHA |
| Published or released | Successful publication/deployment evidence and a reread of the resulting surface |

Keep bugs in Issues, features/refactors on the board, and PRs linked as evidence. Consumer engine updates flow through their own reviewed product.lock changes. Permanent deletion needs exact-target approval.

# Security Policy

## Reporting a Vulnerability

| Channel | Scope |
| --- | --- |
| [GitHub Private Vulnerability Reporting](https://github.com/Colorado-Startups/guildalf/security/advisories/new) | Security vulnerabilities, secret leaks, or authentication bypasses in this repository |

Do not open a public issue, pull request, or commit for a suspected vulnerability.

## Supported Versions

| Version | Security Fixes |
| --- | --- |
| Latest `main` | Supported |
| Latest release tag (`v*`) | Supported |
| Older tags and forks | Unsupported |

## Security Boundaries

| Control | Implementation |
| --- | --- |
| Private founder financials | `worker/src/domain.ts` (`toPublicMember`) and `worker/src/db.ts` exclude `private_metric_usd` from every public query, HTML view, API route, and `/mcp` payload |
| Strict CSP | `worker/src/index.ts` serves SSR HTML with `script-src https://static.cloudflareinsights.com`, `connect-src 'self' https://cloudflareinsights.com`, `object-src 'none'`, and `frame-ancestors 'none'` |
| Webhook authentication | `worker/src/domain.ts` verifies HMAC-SHA256 signatures with constant-time SHA-256 digest comparison |
| Secret storage | Secrets live exclusively in Wrangler secrets (`wrangler secret put`), never in `wrangler.jsonc`, `blueprints/guildalf.yaml`, or git history |

## Incident Response

1. Rotate any exposed credential or webhook secret via `wrangler secret put` immediately.
2. Audit `spark_events` in Cloudflare D1 for unauthorized awards.
3. File a private advisory so maintainers can publish a fix and release notes cleanly.

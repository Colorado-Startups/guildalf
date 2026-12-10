# Security Policy

## Reporting a Vulnerability

| Channel | Scope |
| --- | --- |
| [GitHub Private Vulnerability Reporting](https://github.com/Colorado-Startups/communitas/security/advisories/new) | Security vulnerabilities, secret leaks, or authentication bypasses in this repository |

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
| Private founder financials | `plugin/lib/communitas/karma_engine.rb` and `plugin/plugin.rb` strip all dollar metrics from public serializers and JSON endpoints |
| Webhook authentication | `worker/src/index.ts` verifies HMAC-SHA256 signatures with constant-time comparison via `node:crypto` `timingSafeEqual` on SHA-256 digests |
| Secret storage | Secrets live exclusively in Wrangler secrets (`wrangler secret put`) or server environment variables, never in `wrangler.jsonc`, `blueprints/communitas.yaml`, or git history |
| Zero core fork | Discourse security patches apply directly via upstream `discourse_docker` rebuilds |

## Incident Response

1. Rotate any exposed credential or webhook secret immediately.
2. Audit webhook logs and Discourse Gamification score events for unauthorized awards.
3. File a private advisory so maintainers can publish a fix and release notes cleanly.

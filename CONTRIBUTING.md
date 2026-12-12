# Contributing to Guildalf

Thank you for contributing to `Colorado-Startups/guildalf`. Every pull request follows the same path under our [Code of Conduct](CODE_OF_CONDUCT.md) and Apache-2.0 license.

```mermaid
flowchart LR
  Issue["Issue or Proposal"] --> Branch["Feature Branch"]
  Branch --> Test["typecheck + node --experimental-strip-types --test"]
  Test --> Sign["git commit -s (DCO)"]
  Sign --> PR["Pull Request (disclose AI assistance)"]
  PR --> CI["GitHub Actions CI"]
  CI --> Merge["Maintainer Review and Squash Merge"]
```

## Rules

| Rule | Detail |
| --- | --- |
| DCO sign-off | Sign off every commit with `git commit -s` under the [Developer Certificate of Origin](https://developercertificate.org/) |
| AI disclosure | Note in your PR description if an AI agent helped draft code, tests, or docs |
| Three-ecosystem stack | Keep runtime architecture strictly inside GitHub, Cloudflare Workers/D1/R2/Email, and Streamable HTTP `/mcp` |
| Secrets and privacy | Never commit credentials, `.dev.vars`, or personal contact data, and never return `private_metric_usd` in public responses |
| Prose hygiene | Use plain sentences with zero em dashes and zero spaced en dashes |

## Local Verification

```bash
npm --prefix worker run typecheck
node --experimental-strip-types --test worker/test/*.test.ts scripts/*.test.ts
```

## Security Reports

Never open a public issue for a vulnerability. Follow [`SECURITY.md`](SECURITY.md).

# Contributing to Communitas

Thank you for contributing to `Colorado-Startups/communitas`. Every pull request follows the same path under our [Code of Conduct](CODE_OF_CONDUCT.md) and dual-license terms.

```mermaid
flowchart LR
  Issue["Issue or Proposal"] --> Branch["Feature Branch"]
  Branch --> Test["node --test scripts/*.test.mjs worker/test/*.test.mjs"]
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
| License boundary | `worker/`, `scripts/`, `blueprints/`, and docs are Apache-2.0; `plugin/` and `theme-component/` are GPL-2.0 for upstream Discourse compatibility |
| Zero core forks | Never vendor or fork Discourse core files; use plugin hooks, serializers, and theme component outlets |
| Secrets and privacy | Never commit credentials, `.dev.vars`, generated `app.yml` files with real tokens, or personal contact data |
| Prose hygiene | Use plain sentences with zero em dashes and zero spaced en dashes |

## Local Verification

Run the test suite before opening or updating a pull request:

```bash
node --test scripts/*.test.mjs worker/test/*.test.mjs
```

## Security Reports

Never open a public issue for a vulnerability. Follow [`SECURITY.md`](SECURITY.md).

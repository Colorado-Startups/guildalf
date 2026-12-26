# AGENTS.md: Guildalf

Instructions for coding agents and contributors working in `Colorado-Startups/guildalf`.

| Topic | Rule |
| --- | --- |
| Scope | Open-source gamified community platform (`Apache-2.0`). Read [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) first |
| Architecture | Keep runtime strictly inside GitHub, Cloudflare Workers/D1/R2/Email, and Streamable HTTP `/mcp` |
| Checks | Run `npm --prefix worker run typecheck` and `node --experimental-strip-types --test worker/test/*.test.ts scripts/*.test.ts` |
| Shipping | Branch off `main`, commit with `git commit -s` (DCO), disclose AI assistance in PR descriptions, and open a pull request. Never push directly to `main` |
| Secrets & Privacy | Never commit `.dev.vars`, credentials, or personal contact data. Never expose `private_metric_usd` in public responses |
| Security | Report vulnerabilities privately via [`SECURITY.md`](SECURITY.md) |
| Writing | Plain sentences with zero em dashes and zero spaced en dashes |

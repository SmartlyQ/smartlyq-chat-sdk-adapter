# Contributing

Thanks for your interest in the SmartlyQ Chat SDK adapter!

Hand-written package (no generated code): `src/` is the adapter, `tests/` the vitest suite.

```bash
npm ci
npm run typecheck && npm test && npm run build
```

## Never commit secrets

This is a **public** repository. Never commit real API keys (`sqk_live_...` / `sqk_test_...`), webhook secrets (`whsec_...` beyond obvious placeholders), credentials, tokens, internal hostnames, or customer data.

Enable the local pre-commit scan once per clone:

```bash
git config core.hooksPath .githooks
```

CI also runs a gitleaks scan on every push and pull request.

# tests

Cross-package tests. Package-local unit tests live next to the code as `packages/*/src/**/*.spec.ts`.

- [unit/](unit/): tests for repo tooling and for logic that spans packages.
- [integration/](integration/): compiler + runtime tests across packages (templates, DI, router, forms, SSR, security, i18n, devtools), workspace consistency checks, and the generated-docs checks (API reference, error reference).
- [browser/](browser/): tests in real Chrome (`pnpm test:browser`); the examples have their own browser tests next to their sources.
- [e2e/](e2e/): the CLI end to end: `lipi new` → install → build → test → lint → generate → analyze → serve.

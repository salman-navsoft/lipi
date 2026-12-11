# Contributing to LIPI Framework

Thanks for helping build LIPI. Read [ARCHITECTURE.md](ARCHITECTURE.md) and
[TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md) before making non-trivial
changes.

## Prerequisites

- Node.js ≥ 22.18 (see `.nvmrc`). Repo scripts in `tools/scripts` are `.ts`
  files run directly by Node's built-in type stripping.
- pnpm via Corepack: `corepack enable pnpm`. The version is pinned by
  `packageManager` in `package.json` (ADR-017).
- Git

## Setup

```bash
git clone <repo-url> lipi-framework
cd lipi-framework
pnpm install
pnpm verify
```

## Common commands

| Command                        | Purpose                                                                    |
| ------------------------------ | -------------------------------------------------------------------------- |
| `pnpm build`                   | Build all packages (`tsc --build`, incremental)                            |
| `pnpm clean`                   | Remove build outputs                                                       |
| `pnpm typecheck`               | Build, then type-check tests, tools and specs (`tsconfig.check.json`)      |
| `pnpm test`                    | Run all Vitest suites against package sources (no build needed)            |
| `pnpm test packages/di`        | Run the tests under one path                                               |
| `pnpm test:browser`            | Real-browser tests (`*.browser.spec.ts`) in headless Chrome via Playwright |
| `pnpm test:watch`              | Vitest in watch mode                                                       |
| `pnpm lint`                    | ESLint, plus the package layering check (`tools/scripts/check-layers.ts`)  |
| `pnpm format` / `format:check` | Prettier write / check                                                     |
| `pnpm bench`                   | Run `*.bench.ts` micro-benchmarks                                          |
| `pnpm check:exports`           | Load every package's built entry through its `exports` map (needs a build) |
| `pnpm build:examples`          | Build every example with `lipi build`, enforcing its budgets               |
| `pnpm verify`                  | Everything CI runs, in order                                               |
| `pnpm release:check`           | Problems that block a release (versions, labels, manifests, built files)   |
| `pnpm release:pack`            | Build, then pack every package into `release/` (never publishes)           |

## Where things go

- Package code lives in `packages/<name>/src`. Unit tests sit next to it as
  `*.spec.ts`, and micro-benchmarks as `*.bench.ts`. Both are excluded from
  the package build.
- Cross-package tests go in `tests/`.
- DOM tests run in jsdom: start the file with `// @vitest-environment jsdom`.
  Tests that need a real browser (layout, real input events) are named
  `*.browser.spec.ts` and run with `pnpm test:browser`, using the installed
  Google Chrome (`channel: 'chrome'`).
- A new `@lipi-js/*` dependency must be added in three places: `package.json`
  `dependencies`, `tsconfig.json` `references`, and it must be allowed by the
  layer table in `tools/scripts/layers.ts`. `pnpm lint` checks that all three
  agree.
- Tests resolve `@lipi-js/*` imports to `src/` through the `@lipi-js/source` export
  condition. `pnpm test` runs an incremental `tsc --build` first, because the
  Vitest config loads the compiler plugin from its build output.
- Files under `examples/` and `tests/` are compiled by the real `lipi()`
  plugin, so integration tests use genuine `@Component` templates
  (`tests/integration/fixtures/`). Package unit tests are not compiled; they
  exercise the decorator and runtime directly.
- Packages that export components, directives or pipes ship a generated
  `lipi-metadata.json` (ADR-021) so the compiler can use them from
  templates. After changing their selectors, inputs, outputs or pipe names,
  run `pnpm build && node tools/scripts/package-metadata.ts`. A test fails
  while a file is stale.

## Trying the CLI

The `@lipi-js/*` packages aren't published yet. To create a project that
links this checkout's packages:

```bash
pnpm build
node packages/cli/dist/bin.js new my-app --router --skip-install --package-manager pnpm --lipi-source "$PWD" --directory ../my-app
pnpm install --dir ../my-app   # run from this repo, so its pnpm version is used
cd ../my-app && pnpm dev
```

`tests/e2e/cli.spec.ts` does the same in a temp directory, as part of
`pnpm test`.

## Ground rules

1. **No copied code.** Do not copy source from Angular or any other framework.
   Studying public documentation and behaviour is fine, but implementations
   must be your own.
2. **Respect the layering.** A package may only import from lower layers
   (ARCHITECTURE §1) and only through another package's public `exports`.
3. **No new runtime dependencies** in framework packages (ADR-015). Dev
   dependencies need a one-line justification in the PR.
4. **No placeholders.** Don't merge stub methods, `TODO: implement`, or a
   feature that only claims to work. Unfinished work stays on a branch or
   behind a clearly documented "not yet supported" error.
5. **Tests are required.** New behaviour needs tests. Bug fixes need a
   regression test. Compiler errors need an invalid-template fixture that
   asserts the diagnostic code and span.
6. **Performance claims need data.** A PR that claims to make something faster
   must include before/after numbers from the benchmark suite, along with the
   machine, browser and Node version used.
7. **Public API changes** need an update to the docs and the changelog. After
   v1.0, breaking changes require a deprecation period.
8. **Strict TypeScript.** No `any` in public APIs. `// @ts-ignore` is not
   allowed; use `@ts-expect-error` with a reason.

## Code style

- Prettier formatting and ESLint must pass.
- Prefer small pure functions in the compiler and avoid classes unless they
  carry state.
- Hot runtime paths should avoid per-call allocations, `try/catch` in tight
  loops, and polymorphic object shapes.
- Dev-only code goes behind `if (__DEV__)` so production builds strip it.
- Error messages include a code (`LIPI-xxxx`), what went wrong, and how to fix
  it.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/), for
  example `feat(reactivity): add batch()` or
  `fix(compiler-parser): span of unclosed @if`.
- Keep each PR to one concern. Fill in what changed, why, and how it was
  tested.
- CI (build, typecheck, lint and test) must be green before review.

## Releases

All packages share one version. The procedure is in
[RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md#release-procedure). No script
publishes to npm; publishing is a manual step for the project owner.

Every package declares `lipi.stability` in its `package.json`:
`experimental` (public, may change), `internal` (published only for other
LIPI packages) or `stable` (semver guarantees; only from 1.0.0, and only by
the owner's decision).

## Proposing a design change

Open an issue that describes the problem and the options you considered. If
it's accepted, add a new ADR to `TECHNICAL_DECISIONS.md` in the same PR as the
implementation.

## License

By contributing, you agree that your contributions are licensed under the
project's license (MIT, see [LICENSE](LICENSE)).

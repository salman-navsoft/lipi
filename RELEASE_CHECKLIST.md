# v1.0 release checklist

The production-readiness audit of STEP 16. Each check states its status and
the evidence. **v1.0 is not ready to release**: see [Blockers](#blockers).
Nothing has been published.

Last full run: 2026-12-11, `pnpm verify` (exit 0) on Node 22.23.2, pnpm
11.29.0, TypeScript 6.0, Chrome 156, Linux.

Status: **Pass**, **Pass with notes**, **Pending** (scheduled in STEP 16
part 2 or 3), **Blocker**.

## The 18 checks

| #   | Check                             | Status          | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | --------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | All packages build                | Pass            | `pnpm build` (`tsc --build`) builds all 24 packages.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2   | TypeScript strict checks          | Pass            | `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `noUnused*`, `verbatimModuleSyntax`. `pnpm typecheck` also checks tests, tools and examples. No `@ts-ignore`/`@ts-nocheck` in package code; 12 `eslint-disable` comments, each with a reason.                                                                                                                                                                                                                      |
| 3   | Unit tests                        | Pass            | 52 spec files in `packages/*/src` (part of 1,158 Node tests).                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 4   | Integration tests                 | Pass            | 20 files in `tests/integration` (compiled templates, DI, router, forms, SSR, security, i18n, devtools, benchmark runner, package metadata, workspace rules).                                                                                                                                                                                                                                                                                                                                                                      |
| 5   | E2E tests                         | Pass            | `tests/e2e/cli.spec.ts` (`lipi new` → install → build with budgets → test → lint → generate → analyze → serve). 45 real-Chrome tests (`pnpm test:browser`), including every example.                                                                                                                                                                                                                                                                                                                                              |
| 6   | CLI works                         | Pass            | Covered by the E2E test above; `lipi i18n extract` by `tests/integration/i18n.spec.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 7   | Example applications work         | Pass            | 7 examples build with budgets (`pnpm build:examples`) and have browser tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 8   | Package exports work              | Pass            | `pnpm check:exports` (24 packages) and the layering check pass. `tests/e2e/packages.spec.ts` packs every package, checks each tarball holds only `dist/*.js`, `dist/*.d.ts`, README, LICENSE and the manifest, installs the tarballs (nothing linked from the repository) into a `lipi new` project, builds, tests and type-checks it with the installed CLI, and imports every export.                                                                                                                                           |
| 9   | Production builds work            | Pass            | Examples are built in production mode against size budgets; devtools are proven absent from production bundles (`tests/integration/devtools-build.spec.ts`).                                                                                                                                                                                                                                                                                                                                                                      |
| 10  | SSR works                         | Pass            | `tests/integration/ssr.spec.ts`, the `ssr` example's tests, and a manual run of its production server: pages render with hydration markers, unknown routes give 404, path traversal gives 404.                                                                                                                                                                                                                                                                                                                                    |
| 11  | Hydration works                   | Pass with notes | Real-Chrome hydration test in `examples/ssr`. Limits (documented in `packages/hydration/README.md`): no event replay, no partial hydration.                                                                                                                                                                                                                                                                                                                                                                                       |
| 12  | Security tests pass               | Pass            | `tests/integration/security.spec.ts`, sanitizer and Trusted Types tests (enforced in real Chrome), SSRF and path-traversal tests. `pnpm audit`: no known vulnerabilities.                                                                                                                                                                                                                                                                                                                                                         |
| 13  | Documentation is complete         | Pass            | Part 2. New: INSTALLATION.md, GETTING_STARTED.md (a tutorial whose code was run as written in a fresh project: build, tests, lint and `tsc` pass), API_REFERENCE.md (generated; every public export has a summary; a test keeps it in sync), docs/errors.md (generated from the package READMEs; a test fails on undocumented or stale codes), SECURITY.md, CHANGELOG.md. Stale "arrives in STEP n" passages removed from README, ARCHITECTURE and package READMEs; ARCHITECTURE no longer lists the unimplemented `afterRender`. |
| 14  | Error messages are understandable | Pass with notes | All error codes were reviewed (134 after removing `C006`/`C007`). Fixed in this audit: see below. Every code is listed in [docs/errors.md](docs/errors.md) with its sub-range. Remaining: the family naming decision below.                                                                                                                                                                                                                                                                                                       |
| 15  | Public APIs are consistent        | Pass with notes | All public exports of 23 packages were reviewed. Clear defects fixed (below); design decisions listed for the owner.                                                                                                                                                                                                                                                                                                                                                                                                              |
| 16  | Versioning is configured          | Pass            | All packages share one version (lockstep), checked by `pnpm release:check` together with each package's `VERSION` constant. `pnpm release:version <x.y.z>` sets it everywhere and dates the CHANGELOG section. Prereleases are tagged `next` on npm.                                                                                                                                                                                                                                                                              |
| 17  | Changelog is prepared             | Pass            | [CHANGELOG.md](CHANGELOG.md) (Keep a Changelog), an "Unreleased" section listing what exists today. The release script (part 3) turns it into the version entry.                                                                                                                                                                                                                                                                                                                                                                  |
| 18  | npm publishing configuration      | Blocker         | Ready: `pnpm release:pack` stages and packs every package (no `@lipi-js/source` condition, exact `@lipi-js/*` versions, LICENSE added, `publishConfig.access: public`) and prints the `npm publish` commands; nothing is published by any script. Blocked by blockers 1 and 3 (the npm scope, the repository URL).                                                                                                                                                                                                                |

## Fixed during the audit

- **Error messages:**
  - an invalid selector was reported as `LIPI-2020: LIPI-2015: …`; it is now
    `LIPI-2015` alone (test added);
  - three messages referred to roadmap steps ("forms arrive in STEP 10", "STEP
    6", "STEP 8"). `LIPI-2007` now names the element and, for `[(ngModel)]`,
    says to import `FormsModule`; `LIPI-R102` says to check the `lipi()` Vite
    plugin;
  - messages now name what failed: the pipe (`LIPI-P102`/`P103`), the guard's
    route and the returned value's type (`LIPI-RT005`), the array length
    (`LIPI-F003`), the known locales (`LIPI-I002`); `F001`, `F015`, `C004`,
    `R006`, `R106` and `RT002` say what to do; internal failures (`R104`,
    `R105`, `S002`) ask for a bug report.
- **Dead code:** `getComponentScope` (with `LIPI-C006`/`C007`) was used only by
  its own test; the compiler performs these checks (`LIPI-2020`, `LIPI-2002`).
  Removed.
- **Public API:**
  - `Type` was declared twice (core and di); core now re-exports di's;
  - `@lipi-js/core` now re-exports `InjectorOptions` and `AbstractType`, which
    its own `Injector` API uses;
  - core's `ResponseInit` shadowed the DOM type of the same name; renamed
    `ServerResponseInit` (matching `RESPONSE_INIT`);
  - removed internal helpers from public entries: `escapeForScript` and
    `TRANSFER_STATE_ID` (moved to `@lipi-js/core/internal`), `mergeErrors`
    (forms), `staticFile` (ssr).
- **SSR:** rendered pages now send `X-Content-Type-Options: nosniff`, like
  static files (test added).

## Fixed in part 2 (documentation)

- **`lipi new` README:** the generated project README listed pnpm commands
  whatever package manager was chosen; it now uses the chosen one (test
  added).
- **Package descriptions** in `package.json` claimed features that don't
  exist (state transitions, profiling, a sanitizer in `platform-browser`);
  rewritten.
- **Missing error tables:** `I001`/`I002` (i18n), `S002` (platform-server),
  `S020` (ssr), `T001` (testing) and `C021` (core) were thrown but not
  documented.
- **Placeholders removed:** the empty `examples/hello-world` and five empty
  `benchmarks/*` directories (the CLI starter and `benchmarks/frameworks`
  cover them).
- **Known quirk, documented:** in a project created with `--lipi-source`,
  `pnpm add link:…` removes the `lipi` binary from `node_modules/.bin`;
  GETTING_STARTED adds linked packages to `package.json` before installing.

## Fixed in part 3 (publishing)

- **`@lipi-js/compiler` depended on five private packages** and could not be
  installed from npm. The compiler stages (`compiler-ast`, `-parser`,
  `-analysis`, `-optimizer`, `-codegen`) are now published with stability
  _internal_ (see decision 5).
- **No LICENSE in the tarballs:** staging adds the repository LICENSE to
  every package.
- **Stability labels:** every package has `lipi.stability`: _experimental_,
  or _internal_ for the compiler stages. `release:check` rejects _stable_
  before 1.0.0; which packages become stable at 1.0 is decision 6.
- **Source maps** pointed at TypeScript sources that are not shipped; the
  tarballs leave them out (and their `sourceMappingURL` comments).

## Fixed in the pre-release review (security and bugs)

Four independent reviews (sanitizer and DOM sinks, compiler output, SSR and
HTTP, runtime and feature packages) reproduced each finding before it was
fixed; every fix has a regression test. Details are in the CHANGELOG's
"Security" and "Fixed" sections. Summary:

- **Security:** SSR accepted absolute-form and `//host` request targets
  (rendering for another host); `index.html` variants were served
  unrendered; the SSR serializer let attribute values end `<noscript>` and
  similar raw-text elements, let `</style>` end a `<style>` (bound text or
  component CSS), and didn't escape SVG `<style>` text. The VS Code
  extension requires a trusted workspace.
- **Bugs:** compiler output (`providers` copied as text, string contents
  matched by output regexes, `@let` text merging, SVG namespace in blocks,
  `Infinity`, CSS scoping), teardown order, reactivity error recovery,
  `@for` after a render error, DI destroy rules, forms rebinding and reset,
  router guards and link commands, i18n locale race, pipe formatting.
- **Not fixed (low):** a URL with a malformed percent escape is shown
  re-encoded after navigation (router README).
- **Documented, by design:** templates are trusted code (expressions can
  reach globals, as in Angular); the `lipi` Trusted Types policy vouches for
  whatever reaches the runtime's `template()` (SECURITY.md).

`pnpm verify` after these changes: 1,158 Node tests and 45 browser tests
pass, plus build, typecheck, lint, format, examples and export checks.

## Release procedure

Nothing here publishes; the last step is manual and needs the owner.

1. `pnpm release:check`: lockstep versions, `VERSION` constants, stability
   labels, manifests, built files, CHANGELOG.
2. `pnpm release:version <x.y.z>` (try `--dry-run` first), then `pnpm verify`
   and review the diff.
3. `pnpm release:pack`: writes `release/*.tgz` and prints the `npm publish`
   commands, in dependency order.
4. A maintainer with access to the npm scope runs those commands.

## Decisions for the owner

These change public API or project policy, so they are not made unilaterally.

1. **`@lipi-js/runtime` is public but compiler-private.** Compiled templates
   import its instructions, so it must be published. Proposal: label it
   "internal, no semver guarantees" and move the hooks other packages use
   (devtools, hydration, animations, server) to `@lipi-js/runtime/internal`.
2. **`@internal` members ship in type declarations** (`stripInternal` is off),
   e.g. `RouterEvents.emit`, `AbstractControl.setParent`. Enabling
   `stripInternal` breaks packages that use each other's internal members;
   the alternative is moving those members behind `/internal` entries.
3. **Error code families overlap:** `LIPI-R` spans reactivity (R0xx), runtime
   (R1xx), hydration (R2xx) and security (R3xx), while `LIPI-RT` means
   router; `LIPI-P` covers both bootstrap (P0xx) and pipes (P1xx). Renaming
   after v1 would break users who search for codes. Proposal: keep the codes
   and document the sub-ranges in a central error reference (done:
   [docs/errors.md](docs/errors.md); the codes are unchanged).
4. **Naming conventions:** provider shapes (`provideHttpClient(...withX)` vs
   `provideRouter(routes, options)`), declaration groups (`FormsModule` vs
   `VALIDATOR_DIRECTIVES` vs `ANIMATIONS`), testing entry points
   (`@lipi-js/http/testing` vs router testing in `@lipi-js/testing`), boolean signal
   names (`isLoading` vs `navigating`), abort-signal parameters (`abortSignal`
   vs `signal`). Most follow Angular; the rules should be written down.
5. **Publish the compiler stages, or bundle them?** They are published as
   five _internal_ packages because `@lipi-js/compiler`'s type declarations
   refer to their types; bundling would need a declaration bundler. Either
   works for users; publishing is simpler to maintain.
6. **Which packages are stable in 1.0?** All are _experimental_ today. Only
   the owner should promote a package to _stable_ (a semver promise).

## Blockers

1. **Resolved: npm scope.** The `@lipi` scope belongs to an existing `lipi`
   organization we can't publish to, so the packages are published as
   `@lipi-js/*` (the `lipi-js` npm organization, owned by the project owner,
   2026-12-11).
2. **The VS Code extension is experimental and unpublished.** Templates
   are type-checked by `lipi check` and `lipi build`, and
   `@lipi-js/language-service` (an LSP server) gives editors template errors,
   hover, go-to-definition and completion (milestone 12b). The extension in
   `editors/vscode` starts that server; it has not been tested inside VS
   Code here, and publishing it needs a Marketplace publisher account. The
   owner decides whether 1.0 waits for it.
3. **No git history or remote repository.** Package `repository`/`homepage`
   fields and changelog links need them.
4. **No private channel for security reports.** SECURITY.md says so; the
   owner must provide one (an address or GitHub private vulnerability
   reporting) before release.

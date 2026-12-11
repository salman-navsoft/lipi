# LIPI Framework — Technical Decisions

Architecture Decision Records (ADRs). Each record has one of these statuses:
**Accepted** (decided), **Provisional** (decided, but to be re-checked by a
benchmark or prototype at the named step), or **Superseded**.

To change a decision, add a new ADR that supersedes the old one. Do not
rewrite history.

---

## ADR-001 — TypeScript for compiler and runtime; Rust only on proven need

**Status**: Accepted

- **Context**: Compilation speed matters, but a second language raises the
  contributor barrier and complicates the build.
- **Decision**: Everything is written in strict TypeScript. A Rust or WASM
  rewrite of a compiler stage is considered only if profiling on real projects
  shows that stage dominates build time _and_ a TS-level fix is not enough.
- **Consequences**: There is one toolchain. The compiler is designed with
  pure, stage-isolated functions, so a single stage could be swapped later.

## ADR-002 — AOT-only template compilation in production

**Status**: Accepted

- **Decision**: Templates are compiled at build time. The browser bundle never
  contains the template parser or compiler. Runtime decorators record
  metadata (for tests and tooling) but never compile templates.
- **Consequences**: Bundles are smaller, startup is faster, and the framework
  is CSP-safe. Tests that mount components need the compiler, so they run
  through a Vitest/Vite plugin, which must exist from STEP 6.

## ADR-003 — Compiler and runtime communicate only through generated code

**Status**: Accepted

- **Decision**: No package on the compiler side imports the runtime, and the
  reverse is also true. The contract is the instruction set plus
  `define*()` definitions.
- **Consequences**: Each half can be tested in isolation. The instruction set
  must be versioned (see ADR-012).

## ADR-004 — TC39 standard decorators, not `experimentalDecorators`

**Status**: Accepted

- **Context**: TypeScript ≥ 5.0 supports standard decorators.
  `experimentalDecorators` plus `emitDecoratorMetadata` is legacy and depends
  on `reflect-metadata`.
- **Decision**: Use standard decorators. Injection uses `inject()`, and
  inputs/outputs use `input()`, `output()` and `model()` functions.
- **Consequences**: There are no constructor parameter decorators
  (`@Inject()` in a constructor), and Angular code that relies on them needs
  migration. In exchange there is no tsconfig flag friction, no metadata
  polyfill, and the compiler can read everything statically.

## ADR-005 — Ownership tree for automatic cleanup

**Status**: Accepted

- **Decision**: Effects, DOM listeners and child views are registered on the
  current owner (a view, a component or an injector). Disposing the owner
  disposes everything below it.
- **Consequences**: Apps need no manual unsubscribe. Leaks become testable:
  after destroying a view, the active-effect count must return to its
  baseline.

## ADR-006 — Hybrid change model without zone.js

**Status**: Provisional (re-check in STEP 6)

- **Context**: Angular users write plain fields (`title = 'x'`) and expect
  them to update. Pure fine-grained reactivity would silently ignore those
  writes.
- **Decision**: Signal reads are tracked precisely. Plain-field reads in
  bindings subscribe to a per-component refresh signal. That signal is bumped
  after template event handlers run, after input changes, and on
  `markForCheck()`. This is the `OnPush` semantics Angular developers know.
- **Alternatives rejected**:
  - zone.js: patches globals, adds startup cost and bundle size.
  - Compiler-converted fields: hidden magic that breaks when code mutates
    fields outside the class.
  - Signals only: unfamiliar to the Angular developers LIPI is aimed at.
- **Consequences**: Plain fields written from async code need a signal or
  `markForCheck()`. This must be documented, and dev mode should warn where
  possible.

## ADR-007 — Synchronous effect flush at batch end

**Status**: Provisional (re-check with STEP 2 and STEP 15 benchmarks)

- **Decision**: Effects flush at the end of the outermost `batch()`. A write
  outside a batch flushes immediately. Template event handlers are wrapped in
  `batch()`.
- **Alternatives**: microtask-deferred flushing (as in Angular and Vue). This
  batches automatically, but makes DOM state after a write asynchronous and
  makes tests more awkward.
- **Consequences**: The DOM is consistent right after a write, which keeps
  tests deterministic. Code that writes many signals outside handlers should
  use `batch()`.

## ADR-008 — Own expression language, compiled to JS

**Status**: Accepted

- **Decision**: Template expressions are a restricted JS subset plus pipes and
  `?.`. They are parsed by LIPI and emitted as plain JS, with identifiers
  resolved statically to locals or `ctx.*`.
- **Consequences**: There is no runtime evaluation. The compiler knows every
  dependency, which enables constant folding and security checks. Some JS
  constructs are not allowed in templates.

## ADR-009 — Vite for app dev server and production bundling

**Status**: Accepted

- **Context**: Writing a dev server, HMR transport, bundler, minifier and
  tree-shaker would take years and would not differentiate LIPI.
- **Decision**: `@lipi-js/compiler` exposes a Vite plugin. `lipi serve` and
  `lipi build` drive Vite programmatically.
- **Consequences**: LIPI owns the part that matters (template/TS compilation).
  Vite becomes a dependency of `@lipi-js/cli` only, not of runtime packages.

## ADR-010 — ESM-only packages, explicit exports, `sideEffects: false`

**Status**: Accepted

- **Decision**: No CommonJS builds. Each package has an `exports` map, and
  deep imports are only possible through declared subpaths.
- **Consequences**: Tree-shaking works and the internal/public boundary is
  enforced. Node ≥ 20 is required for tooling.

## ADR-011 — Direct event listeners first, delegation only with evidence

**Status**: Provisional (STEP 15)

- **Decision**: STEP 5 attaches listeners directly. Event delegation is
  evaluated with the 1k/10k-row benchmarks before it is adopted.

## ADR-012 — Lockstep versioning; compiler sub-packages bundled on publish

**Status**: Accepted

- **Decision**: All `@lipi-js/*` packages share one version number. The
  `compiler-*` packages are workspace-internal and bundled into
  `@lipi-js/compiler` when published. `@lipi-js/runtime` is published, but its API
  is documented as compiler-private, with no stability promise for direct use.
- **Consequences**: There are no compiler/runtime skew bugs and the public
  surface is small. The release tooling must bundle the compiler (STEP 16).
- **Amendment (2026-12-11, pending owner approval)**: the release tooling
  publishes the `compiler-*` packages instead of bundling them, labelled
  `lipi.stability: "internal"`. `@lipi-js/compiler`'s type declarations refer
  to their types, so bundling would also need a declaration bundler. Lockstep
  versions and exact `@lipi-js/*` dependency versions keep the stages in step
  with the compiler. Revisit if the owner prefers a single package
  (RELEASE_CHECKLIST.md, decision 5).

## ADR-013 — No RxJS dependency

**Status**: Accepted

- **Decision**: Async APIs are Promise-based and/or signal-based
  (`resource`, `httpResource`). Where a stream is unavoidable
  (`valueChanges`, router events), LIPI exposes a minimal `Subscribable<T>`
  (`subscribe(observer) → { unsubscribe() }`) that interoperates with RxJS
  `from()`.
- **Consequences**: Bundles are smaller and there is one reactive model.
  Angular users lose operator chains unless they add RxJS themselves. An
  optional `@lipi-js/rxjs-interop` may follow later.

## ADR-014 — Shared IR for DOM, SSR and hydration targets

**Status**: Accepted

- **Decision**: One template IR drives three codegen targets. The SSR target
  emits string concatenation and needs no DOM emulation on the server. The
  hydrate target walks existing DOM instead of cloning templates.
- **Consequences**: Server and client output stay structurally consistent by
  construction. Block boundaries use comment markers in SSR output.

## ADR-015 — Minimal dependency policy

**Status**: Accepted

| Allowed                                                                          | Where                                         |
| -------------------------------------------------------------------------------- | --------------------------------------------- |
| `typescript`                                                                     | compiler (peer dependency), dev               |
| `vite`                                                                           | cli and the compiler plugin (peer dependency) |
| `vitest`, `jsdom`, `@playwright/test`, `eslint`, `prettier`, `typescript-eslint` | dev only                                      |

Runtime packages (`reactivity`, `di`, `core`, `runtime`, `platform-browser`,
`common`, `router`, `forms`, `http`, …) have **zero third-party runtime
dependencies**. Adding any new dependency requires a short justification in
the PR.

## ADR-016 — Keep Angular-familiar names where they aid migration

**Status**: Accepted

- **Decision**: LIPI keeps lifecycle hook names (`ngOnInit` and so on),
  `*ngIf`/`*ngFor`/`[(ngModel)]` and similar familiar names, as the project
  brief requires. All implementations are written independently. **No Angular
  source code is copied.**

## ADR-017 — Toolchain pins: TypeScript 6.0 and pnpm 11

**Status**: Provisional (revisit before STEP 6 and at each step that adds tooling)

- **TypeScript `~6.0.x`**: TypeScript 7 (the native port) exposes only an
  `unstable/*` programmatic API, and `typescript-eslint` supports
  `typescript <6.1`. The LIPI compiler depends on a stable TS API for
  component discovery and the transform (ARCHITECTURE §2.1). Move to 7.x once
  its API is stable and lint tooling supports it.
- **pnpm `11.29.0`**: Under Corepack 0.34, any pnpm 12 pinned through
  `packageManager` (or `devEngines`) is SIGKILLed at startup, even for
  `pnpm --version`. An unpinned pnpm 12 runs, but pinning is required for
  reproducible installs. Revisit when Corepack or pnpm fixes this.
- **Supply-chain policy**: pnpm's minimum-release-age check stays enabled. We
  pick a slightly older version rather than adding
  `minimumReleaseAgeExclude` entries.
- **Node `>=22.18`**: needed for unflagged TypeScript type stripping, which
  runs `tools/scripts/*.ts`. It is also within Vitest 5's engine range.

## ADR-018 — Standard decorators are lowered by TypeScript, not Oxc

**Status**: Accepted (re-check when Oxc implements TC39 decorators). Since
STEP 6, apps, examples and integration tests use the `lipi()` plugin. The
interim plugin is used only by package unit tests, which exercise
uncompiled `@Component` classes.

- **Context**: Vite 8 transforms TypeScript with Oxc, which implements only
  legacy (`experimentalDecorators`) decorators. Node 22 can't run decorators
  natively, so `@Component` classes fail with a `SyntaxError` under Vitest
  and Vite.
- **Decision**: Files that contain decorators are transpiled with
  `ts.transpileModule` before Oxc sees them. For repository tests and
  benchmarks this is done by `tools/build/vite-standard-decorators.ts`. For
  applications, the `@lipi-js/compiler` Vite plugin (STEP 6) performs the
  TypeScript transform anyway, and will replace the decorator with a static
  definition (§5.2).
- **Consequences**: Decorated files take a slower transform path in tests,
  which is not noticeable at the current size. ADR-004 (standard decorators)
  stands. Package builds use `tsc`, which supports standard decorators
  natively.

## ADR-019 — The compiler has its own copy of the selector parser

**Status**: Accepted (STEP 6)

- **Context**: Both `@lipi-js/core` (metadata validation) and the compiler
  (template matching) need selector parsing. ADR-003 forbids the compiler
  from importing runtime-side packages, and a new shared leaf package for
  about 200 lines is more structure than it is worth.
- **Decision**: `@lipi-js/compiler-analysis` has its own copy.
  `tests/integration/selectors.spec.ts` runs both parsers over one corpus
  (valid and invalid selectors, plus matching) and fails if they disagree.
- **Consequences**: A change to selector syntax must be made in both files;
  the test enforces it.

## ADR-020 — Plain-field refresh: every component-reading binding subscribes

**Status**: Provisional (revisit with template type-checking)

- **Context**: ADR-006 wanted signal-only bindings not to subscribe to the
  refresh signal. Telling `count()` (a signal read) from `fullName()` (a
  method that reads plain fields) needs type information, which the
  compiler doesn't have yet.
- **Decision**: Every binding that reads a component member also reads the
  component's `refresh` signal. Template event handlers, input changes and
  `markForCheck()` bump it. Bindings over template locals only (for
  example, `@for` rows reading `item()`) do not subscribe.
- **Consequences**: After an event, a component's member-reading bindings
  re-evaluate, roughly what Angular's OnPush does on an event. A DOM write
  still happens only if a value changed. Once type-checking exists, bindings
  provably reading only signals can skip the subscription. That is a STEP 15
  optimization candidate.

## ADR-021 — Libraries describe their declarations in `lipi-metadata.json`

**Status**: Accepted (STEP 8)

- **Context**: The compiler matches selectors and checks inputs at build
  time, but a library's build output (with lowered decorators) can't be read
  statically.
- **Decision**: A package declares `"lipi": { "metadata": "./lipi-metadata.json" }`.
  The JSON lists components, directives and pipes by exported class name,
  with selectors, inputs, outputs, `exportAs`, pipe names and purity.
  `extractPackageMetadata()` generates it from the sources
  (`node tools/scripts/package-metadata.ts` regenerates every package's
  file). `@lipi-js/common` and `@lipi-js/router` ship one, and a test checks they
  match the sources.
- **Consequences**: Third-party LIPI libraries work the same way. Packages
  without the file can't contribute template declarations (LIPI-2020).

## ADR-022 — Vitest's persistent module cache is disabled

**Status**: Accepted (STEP 8)

- **Context**: Vitest 5's `fsModuleCache` keys transformed modules by source
  text. When the compiler plugin changes but a fixture doesn't, tests run
  stale compiled output. In STEP 8 this briefly hid a real codegen
  regression.
- **Decision**: `fsModuleCache: false` in all Vitest configs.
- **Consequences**: Slightly slower test start-up. Revisit if the plugin
  can contribute to the cache key.

## ADR-023 — Node injectors can name their environment injector

**Status**: Accepted (STEP 9)

- **Context**: Route `providers` must be visible to guards and resolvers,
  which run before any component exists, and to routed components, which
  must also see services from their component tree (the outlet's
  ancestors). LIPI has one injector chain per lookup, so it can't follow the
  component tree and the route hierarchy at the same time.
- **Decision**: `new Injector(providers, parent, { kind: 'node', environment })`.
  A lookup walks the node injectors as before. When it reaches the
  environment part of the chain, it continues in the nearest node
  injector's `environment` instead. Route injectors are environment
  injectors chained to their parent route's injector, then the root. The
  outlet creates a node injector for each routed component, providing its
  `ActivatedRoute` and naming the route's injector.
- **Consequences**: Lookup order for routed components is component tree,
  then route providers, then the application. Route injectors are created
  on first match and live until the application is destroyed, as in
  Angular. Giving an environment injector an `environment` is an error
  (`LIPI-DI008`).

## ADR-024 — Router state is a chain of signal-backed routes

**Status**: Accepted (STEP 9)

- **Context**: Angular's router exposes Observables. LIPI has no RxJS and
  renders through signals.
- **Decision**:
  - `ActivatedRoute` exposes `params`, `queryParams`, `data`, `url`,
    `fragment` and `firstChild` as signals. A navigation that keeps a route
    (same configuration at the same level) reuses the instance and its
    component, and updates the signals in one batch. Effects flush in
    creation order, so parent outlets update before nested ones.
  - Without named outlets, the state is a single chain, not a tree.
  - `RouterOutlet` is a directive on `<router-outlet>` that creates the
    routed component with `createComponent` and inserts it as the outlet's
    next sibling. It doesn't need `ViewContainerRef`, which only exists on
    `<ng-template>` (STEP 8).
  - `navigateByUrl` resolves `false` on cancellation and rejects on errors.
    A cancelled back/forward navigation restores the URL with
    `replaceState`, like Angular's default.
  - The first outlet starts the initial navigation; there is no
    application-initializer mechanism yet.
- **Consequences**: Components read route state with plain `computed()`.
  Named and auxiliary outlets, matrix parameters, custom matchers and route
  reuse strategies are out of scope until a later step needs them.

## ADR-025 — Directives on an element are lazy providers of its injector

**Status**: Accepted (STEP 10)

- **Context**: Forms need directives on one element to inject each other
  (`NgModel` → the value accessor), independent of attribute order. STEP 8
  created them one after another, so only earlier ones were visible.
- **Decision**: The `directives()` instruction registers each directive of an
  element as a non-owned lazy factory on the element injector, then
  resolves them in order; a directive injecting a sibling creates it on
  demand. A directive instance's injector has `mergeWithParent`, so the
  element is "self" for `self`, `skipSelf` and `host`. Its `providers` are
  registered only on the element injector. When the element also has a
  component, the directives' `ngAfterViewInit` waits until the component
  exists (`hostComponent()` instruction), which then becomes injectable on
  the element.
- **Consequences**: Angular-like injection between sibling directives and to
  ancestors with `skipSelf`. Cycles are reported by DI (`LIPI-DI002`).
  Directives still can't inject the element's component in their
  constructor (it is created after them).

## ADR-026 — Declaration groups instead of NgModules

**Status**: Accepted (STEP 10)

- **Context**: Angular users import `FormsModule`. LIPI has no NgModules,
  and listing a dozen directives per component is error-prone (forgetting
  an accessor silently breaks a control).
- **Decision**: An exported `const` array whose elements are all
  declarations (or other groups) is a declaration group. The compiler
  expands groups in `imports`, from local files, relative imports and
  package metadata (`{ "kind": "group", "members": [...] }`), and refers to
  members by index (`FormsModule[3][0]`). The runtime already accepted
  nested arrays in `imports`. Declarations reached twice are in scope once.
- **Consequences**: `imports: [FormsModule]` works as in Angular, with no
  module concept: a group is just an array.

## ADR-027 — Forms model on signals

**Status**: Accepted (STEP 10)

- **Context**: Angular's forms expose values and status through mutable
  properties plus Observables. LIPI is signal-based and has no RxJS.
- **Decision**: Controls keep `value`, `touched`, `dirty` and `disabled` in
  signals. Synchronous errors and status are `computed()`, so validators
  that read signals stay current without manual updates. Async validators
  run imperatively on changes, with an `AbortSignal` per run. Groups derive
  value, touched, dirty and disabled from their children.
  `FormControl.reset()` returns to the initial value, which keeps value
  types non-nullable. Directives bind control and accessor in one effect
  per pair, with an echo guard for view-originated values.
- **Consequences**: Templates read `form.invalid()` directly. There are no
  `valueChanges` streams; `effect()`/`computed()` replace them.
  `emitEvent: false` has no equivalent.

## ADR-028 — HttpClient returns Promises; cancellation through AbortSignal

**Status**: Accepted (STEP 11)

- **Context**: Angular's HttpClient returns cold Observables: unsubscribing
  cancels, and operators handle retries. LIPI has no RxJS dependency
  (minimal dependencies), and signals cover the reactive use cases.
- **Decision**: Methods return Promises. Cancellation uses the standard
  `signal` option, and aborts reject with the signal's reason, as `fetch`
  does. Interceptors are `(req, next) => Promise<HttpResponse>`, run in an
  injection context. Reactive loading is `httpResource()`, built on
  `resource()`, which aborts outdated requests. Errors are
  `HttpErrorResponse` (status 0 for network failures and timeouts).
- **Consequences**: `await http.get(...)` works without extra libraries.
  There are no progress events or multi-value streams. A request starts
  when the method is called (Promises are eager), unlike Angular's lazy
  Observables.

## ADR-029 — The CLI drives the project's own tools

**Status**: Accepted (STEP 12)

- **Context**: A CLI that bundles its own Vite, Vitest and ESLint can drift
  from the versions a project uses, and adds weight.
- **Decision**: `@lipi-js/cli` declares Vite as a peer dependency and loads the
  project's copy (from the project root, falling back to its own).
  `lipi test` and `lipi lint` run the project's installed Vitest and ESLint
  binaries. Configuration lives in `lipi.config.ts`, loaded with Node's
  built-in type stripping (Node ≥ 22.18), or `.mjs`/`.js`/`.json`. Budgets
  are measured on the build output: gzip level 9 by default, with
  "initial" meaning entry chunks plus their static imports and CSS.
  Generated projects depend on `@lipi-js/*` at the CLI's own version.
- **Consequences**: The CLI stays small (no runtime dependencies beyond the
  Vite peer). Tooling upgrades are the project's choice. The end-to-end
  test runs the built binary in a separate process, because the test
  runner's module conditions would otherwise leak into Vite's config
  loading.

## ADR-030 — Server rendering reuses the compiled render code; hydration claims nodes by markers

**Status**: Accepted (STEP 13)

- **Context**: Server output and client rendering must agree exactly, or
  hydration fails. A separate string-generating compiler target would
  duplicate every template feature (blocks, directives, projection, styles)
  and could drift from the client.
- **Decision**:
  - **Server:** the same compiled render functions run against a small
    server DOM in `@lipi-js/platform-server`. `globalThis.document` resolves
    per render through `AsyncLocalStorage`. Rendering waits for
    `PendingTasks` (navigations, HTTP), then serializes. Through
    `ServerHooks` on the document, the runtime records:
    - each block, container and `<ng-content>` anchor (`lipi:a<n>`);
    - each view start before those anchors (`lipi:v<n>`);
    - component hosts (`lipi-h`) and slot anchors (`lipi-p`);
    - empty and adjacent text, preserved with `lipi:t` / `lipi:s`.
  - **Client:** `renderView` says where each view goes (host, anchor,
    projection slot). `template()` asks the hydration session for the
    matching server nodes, checks their structure, and returns them instead
    of a clone. Claims are keyed by markers rather than render order, so
    views rendered after async work (client navigation, data) still find
    their nodes until the app is stable. The session then removes
    unclaimed server nodes. Server component hosts that a template doesn't
    contain (a routed component after its outlet) are set aside for the
    outlet. Mismatches render that part on the client and warn
    (`LIPI-R201`).
  - **Data:** `TransferState` carries values into the page.
    `withHttpTransferCache()` replays GET responses once, and
    `resource({ initial })` lets `httpResource()` start resolved, so a
    hydrated page doesn't show a loading state.
  - **Cost:** the runtime has only thin hooks. The session lives in
    `@lipi-js/hydration` (installed through the `CLIENT_HYDRATION` token), and
    the server bookkeeping lives in `@lipi-js/platform-server`. Apps without
    SSR don't ship either; platform services are separate modules for the
    same reason.
  - **Security:** relative HTTP requests on the server resolve against a
    configured origin, never the request's `Host` header (SSRF).
    Transferred state is escaped for `<script>`. The Node handler refuses
    paths outside the build and dotfiles.
- **Consequences**:
  - **Parity:** server and client markup are identical by construction.
    The test compares them on a fixture covering text edge cases, all
    blocks, components, projection and a ViewContainerRef directive.
  - **Moving nodes:** claimed nodes are moved within the document in one
    task (no repaint), which loses focus inside them.
  - **Not supported:** event replay, partial hydration, streaming.
  - **Size:** the runtime hooks and stability tracking added about 1.3 kB
    gzip to the smallest example; `HttpClient` added about 2 kB for the
    transfer-cache check and task tracking. Measured with `lipi build`;
    not a performance claim.

## ADR-031 — Security contexts decided at compile time, Trusted Types policies at runtime

**Status**: Accepted (STEP 14)

- **Context**: `[innerHTML]` was an error until a sanitizer existed (since
  STEP 6). Apps under a strict CSP (Trusted Types) also need the
  framework's own `innerHTML` use (template parsing) to be allowed without
  allowing everything.
- **Decision**:
  - **Contexts:** the compiler maps each DOM binding to a context from the
    element and property: HTML, URL, srcset, resource URL, or none. It wraps
    the value in the matching runtime instruction. Directive and component
    inputs are not DOM sinks and are not wrapped.
  - **HTML:** sanitized by an allowlist (Angular's element and attribute
    lists, minus `style`, `id` and `name`). Parsing is inert (template
    content), and the output is re-parsed until stable (mutation XSS).
  - **Resource URLs** can't be checked by looking at them, so they must be
    explicitly trusted.
  - **`DomSanitizer.bypassSecurityTrust*`** creates frozen values that carry
    their context; using one in another context throws.
  - **Trusted Types:** policy `lipi` wraps compiled templates and sanitizer
    output, and `lipi#unsafe-bypass` wraps bypassed values. A CSP can
    therefore allow LIPI while forbidding bypasses.
- **Consequences**: `[innerHTML]` works safely, including on the server
  (the same sanitizer runs on the server DOM). The sanitizer is only bundled
  by apps that bind HTML or use `DomSanitizer`/`sanitizeHtml`. A real-Chrome
  test runs with Trusted Types enforced. There are no development-mode
  warnings when content is stripped yet (LIPI has no dev/prod mode switch).

## ADR-032 — Leave animations through a runtime hook; runtime i18n with ICU messages

**Status**: Accepted (STEP 14)

- **Context**: Leave animations need DOM removal to wait, but view
  destruction is synchronous and spread over blocks and containers. i18n
  needs plural rules and a locale that can change while the app runs.
- **Decision**:
  - **Animations:** the runtime has one hook. `destroyView()` collects the
    registered leave animations of elements in the view before disposing
    it, then removes the view's nodes when they settle. `@for` skips its
    bulk-clear fast path while any leave animation is registered.
    `@lipi-js/animations` provides the `animateEnter`/`animateLeave`
    directives (classes or a Web Animation function). They are inactive on
    the server, while hydrating, and under reduced motion.
  - **i18n:** messages are looked up at runtime from catalogs, using a
    parsed ICU subset with `Intl.PluralRules`/`NumberFormat`/
    `DateTimeFormat`. The locale is a signal; `t()` and the impure
    `translate` pipe read it, so bindings update on a switch. Lazy catalogs
    are pending tasks (SSR waits). Key extraction is a CLI scan of literal
    keys.
- **Consequences**: Animations cost nothing in apps that don't use them
  (one set check in `destroyView`). Translations are not compiled into
  templates, so a wrong key shows at runtime (as the key) rather than at
  build time. Template-level i18n (an `i18n` attribute) is a possible later
  addition.

## ADR-033 — Devtools through a null-by-default runtime hook and an in-page panel

**Status**: Accepted (STEP 14)

- **Context**: Developers need to see components and signal values. A
  browser extension needs separate distribution and review. Devtools code
  must not cost anything in production.
- **Decision**: The runtime calls `devtoolsHook()?.componentCreated(...)`
  after creating a component, and registers `componentDestroyed` on its
  owner scope. `enableDevtools()` installs the hook, keeps a signal of live
  components, and derives nesting from the DOM. It adds a panel built from
  plain DOM in a shadow root, updated by LIPI effects; packages aren't
  compiled by the template compiler, so the panel has no templates. Apps
  enable it under `import.meta.env.DEV`.
- **Consequences**: With devtools off, the cost is a null check per
  created component. Production bundles contain no devtools code (a test
  verifies it). The panel and the console API (`__LIPI_DEVTOOLS__`) cover
  inspection; an extension could be built on the same API later.

## ADR-034 — Cross-framework benchmark: shared contract, adapted reference apps, generated report

**Status**: Accepted (STEP 15)

- **Context**: The project rules forbid speed claims without fair,
  reproducible benchmarks. A comparison is only fair if every framework
  does the same work, each app is written the way its own community would
  write it, and the published numbers can't be edited by hand.
- **Decision**:
  - **Same input and output:** every app renders the same markup, uses the
    same seeded row data and the same stylesheet. The runner checks the
    exact resulting DOM after each measured click; a wrong result is
    recorded as a failure, never as a time.
  - **Reference implementations:** the Angular, React, Vue, Svelte and
    Solid apps are adapted from js-framework-benchmark (Apache-2.0) with
    their state logic unchanged; only markup, data source and bundler
    differ. LIPI and vanilla JS are written for the suite.
  - **Measurement:** Chrome traces, click to the end of the last paint,
    fresh page per sample, seeded random order, CPU throttling, medians
    and 95% confidence intervals.
  - **Report:** PERFORMANCE.md is generated only from results.json (a test
    rejects comparative words in its prose), and both are committed together.
  - **Isolation:** each framework is a dependency of its own private app
    package in the workspace; install scripts stay disabled.
- **Consequences**: Anyone can rerun `pnpm bench:frameworks` and compare
  with the committed raw data. The numbers describe one machine and a
  synthetic workload; PERFORMANCE.md states these limits. Updating a
  framework means changing one pinned version and rerunning.

## ADR-035 — Template type-checking with in-class type-check blocks

**Status**: Accepted (milestone 12b)

- **Context**: Template expressions were only resolved by name; their types
  were never checked against the component class. For a TypeScript-first
  framework that is the main gap (release blocker 2).
- **Decision**:
  - **Type-check blocks:** for each component, generate TypeScript that
    restates the template (expressions against `ɵctx`, the component
    instance; `@if`/`@for`/`@switch` as statements; bindings as calls to
    typed helper functions) and let the TypeScript compiler check it
    together with the project. No type system of our own.
  - **Inside the class:** the block is a static method inserted before the
    class's closing brace, in a virtual copy of the file. Imported classes
    are in scope by their local names, and private/protected members are
    accessible, as they are to the compiled template at runtime.
  - **Mapping:** generated code carries `[start, end) → template span`
    mappings; an error is reported at the smallest mapping that covers it,
    as `LIPI-2030` with the TypeScript message, generated names replaced by
    template names. Errors elsewhere in the file are shifted back to their
    original positions.
  - **When:** `lipi check`, and `lipi build` before building. Not in the
    dev server or the Vite plugin, which compile one file at a time.
- **Consequences**: Checking costs one TypeScript program for the project
  (about 7 s for this repository's 310 files and 79 templates). Inputs and
  outputs are typed from the class fields, so output fields are now part of
  package metadata (`outputFields`). Generic directives are checked with
  `unknown` type arguments and `let-` template variables are `any`; both
  are documented limitations.

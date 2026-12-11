# LIPI Framework — Roadmap

Each step is complete only when its **exit criteria** are verified: it builds,
type-checks under strict mode, its tests pass and its documentation is
updated. Steps are done in order. A later step never fakes an unfinished
earlier one.

| #   | Milestone                                                               | Status      |
| --- | ----------------------------------------------------------------------- | ----------- |
| 0   | Architecture & planning                                                 | Done        |
| 1   | Monorepo & project setup                                                | Done        |
| 2   | Reactive engine (signals)                                               | Done        |
| 3   | Component system (decorators, metadata, lifecycle API)                  | Done        |
| 4   | Template lexer, parser, AST, diagnostics                                | Done        |
| 5   | DOM runtime & rendering engine                                          | Done        |
| 6   | Data binding: compiler ↔ runtime integration (**first vertical slice**) | Done        |
| 7   | Dependency injection & services                                         | Done        |
| 8   | Directives & pipes (+ content projection)                               | Done        |
| 9   | Router                                                                  | Done        |
| 10  | Forms                                                                   | Done        |
| 11  | HTTP client                                                             | Done        |
| 12  | CLI & build system                                                      | Done        |
| 13  | SSR & hydration                                                         | Done        |
| 14  | Testing utils, devtools, animations, i18n, security                     | Done        |
| 15  | Performance engineering & benchmarks                                    | Done        |
| 16  | Production readiness & v1.0                                             | Done        |
| 12b | Template type-checking & language service (gap 3 below)                 | In progress |

---

## Exit criteria per step

**STEP 1 — Monorepo**

- `pnpm install`, `pnpm build`, `pnpm typecheck`, `pnpm lint` and `pnpm test`
  all succeed from a clean clone.
- Every package has a manifest with an `exports` map, a `tsconfig` that is
  part of the project references, and an empty but buildable `src/index.ts`.
- Layering rules (ARCHITECTURE §1) are encoded in the project references.

**STEP 2 — Reactivity**

- `signal`, `computed`, `effect`, `untracked`, `batch` are implemented and
  tested: diamond dependencies, dynamic dependencies, equality cut-off, nested
  effects, disposal, cleanup and loop detection.
- `resource()` ships only with full abort/race tests. If it is deferred, the
  deferral is recorded here.
- Micro-benchmarks exist for read, write, computed and effect.

**STEP 3 — Components**

- `@Component`, `input`, `output`, `model`, lifecycle interfaces,
  `defineComponent` and the definition types are implemented and tested.
- Decorator metadata is readable for tests. There is no template compilation
  yet.

**STEP 4 — Parser**

- The lexer, template parser and expression parser are hand-written.
- They cover every construct in ARCHITECTURE §7, with source spans and error
  recovery.
- Fixtures exist for both valid and invalid templates.
- `docs/template-grammar.md` is written.

**STEP 5 — Runtime**

- The instruction set, views, anchors, component mount/destroy and listener
  cleanup are implemented.
- jsdom tests and real-browser tests (Vitest browser mode or Playwright)
  exist.
- A counter example runs with **hand-written** instruction code, because the
  codegen arrives in STEP 6.

**STEP 6 — First vertical slice**

- Analysis, the optimizer (initial passes), DOM codegen, the TS transform and
  a **minimal Vite/Vitest plugin** are in place.
- The counter and todo apps run from real `.html` templates.
- Integration tests cover every binding kind, `@if`, `@for` (keyed), `@switch`
  and `@let`.
- Emulated style encapsulation works.
- ADR-006 (hybrid change model) has been validated.

**STEP 7 — DI**: All provider kinds, hierarchical node/environment injectors,
cycle detection with the chain in the error message, and `DestroyRef`.

**STEP 8 — Directives & pipes**: Attribute directives, `ViewContainerRef` /
`TemplateRef`, the `*` microsyntax, pure/impure pipes, and the built-ins.

**STEP 9 — Router**: Matching, outlet, links, params, query, children, lazy
loading, guards, resolvers, events, 404, history, and route providers.

**STEP 10 — Forms**: Reactive and template-driven forms, sync/async
validators, signal-backed state, and `ControlValueAccessor`.

**STEP 11 — HTTP**: A `fetch` backend, all verbs, interceptors, abort and
timeout, and `httpResource`.

**STEP 12 — CLI**: `lipi new | serve | build | generate | test | lint | analyze | update`,
fully working, with bundle budgets enforced in CI.

**STEP 13 — SSR/hydration**: The SSR codegen target, `renderToString`, DOM
claiming, mismatch detection, `TransferState`, and route-aware rendering.

**STEP 14 — Ecosystem**: TestBed, devtools hooks and panel, animations, i18n,
and the sanitizer with Trusted Types.

**STEP 15 — Performance**: A reproducible cross-framework suite and
`PERFORMANCE.md` containing only measured data.

**STEP 16 — v1.0**: The audit, the docs set, publishing configuration (not
published without owner approval), and a blockers list.

---

## STEP 1 notes (where the result differs from the plan)

- **pnpm 11.29.0, not 12.** With Corepack 0.34, any pinned pnpm 12 is killed
  at startup (SIGKILL), even `pnpm --version`. pnpm 11 works. See ADR-017.
- **TypeScript 6.0, not 7.** See ADR-017.
- **Vite is a dev dependency already**, because Vitest requires it as a peer.
  It is still not a dependency of any runtime package.
- **One Vitest config, not a project per package.** Tests resolve `@lipi-js/*` to
  sources through the `@lipi-js/source` export condition.
- The built `exports` are verified by `pnpm check:exports`, which has each
  package import itself by name under plain Node.
- The layering check is `tools/scripts/check-layers.ts`, run by `pnpm lint`.
  ESLint additionally blocks deep `@lipi-js/*/*` imports.
- `tools/*` is not a workspace package pattern. The scripts are plain `.ts`
  files run by Node.
- **Copyright holder** in `LICENSE` is "LIPI Framework contributors". Change it
  if the project should name a person or company.

## STEP 2 notes

- All planned APIs shipped, including `resource()`. Its abort, race,
  reload, local-value and owner-teardown paths are tested.
- **Effects run immediately when created.** This wasn't specified in STEP 0;
  it is needed so render effects produce DOM synchronously.
- **`resource()` semantics:** a params change resets the value to
  `defaultValue` (status `loading`), while `reload()` keeps the value (status
  `reloading`).
- **`@lipi-js/reactivity/internal`** subpath for the runtime's owner hooks.
  ESLint allows `@lipi-js/*/internal` imports, and `check:exports` loads every
  export subpath.
- **Benchmarks run against the built `dist`**, through
  `vitest.bench.config.ts`. Under Vitest's module runner, every
  cross-module call goes through an export getter, which made results 2–9×
  slower and unreliable. Vitest 5's benchmark API is test-context based
  (`test(name, ({ bench }) => …)`).
- **Testing:** unit suites per API, a seeded randomised differential test
  (300 random graphs against naive re-evaluation, including leak checks), and
  an independent verification suite (`verification.spec.ts`) added by a
  parallel review session. These found two bugs, both fixed with regression
  tests:
  1. An effect that destroyed itself and then read a new signal corrupted that
     signal's subscriber list.
  2. `reload()` while `params` threw leaked the reload flag into the next
     params change.

## STEP 3 notes

- **Implemented:** `@Component` (standard decorators) with full metadata
  validation; definitions (`defineComponent`, `getComponentDef`, version
  tag); a selector parser/matcher/canonicaliser; template scopes with
  duplicate-selector detection; `input`, `input.required`, `output`, `model`,
  `model.required`; lifecycle interfaces; and `createComponentInstance` with
  ownership, batching, `ngOnChanges`/`ngOnInit`/`ngAfterViewInit`/
  `ngOnDestroy`, and rollback on failure.
- **Moved out of STEP 3:** `@Directive`/`@Pipe` were in the STEP 3 plan, but
  STEP 8 owns them. Adding them now would only produce untestable stubs.
  `providers`/`inject` arrive with DI (STEP 7). `host` bindings arrive with
  data binding (STEP 6).
- **Toolchain:** Oxc (Vite 8) can't lower standard decorators. A TS-based
  Vite plugin handles decorated files in tests (ADR-018).
- **Open question for STEP 6:** the compiler needs selector parsing for
  template matching. The parser currently lives in `@lipi-js/core`, and
  ADR-003 forbids compiler → runtime-side imports. Options: move it to a
  dependency-free shared package, or give the compiler its own copy. To be
  decided in STEP 6.

## STEP 4 notes

- **Implemented:**
  - `@lipi-js/compiler-ast`: template and expression ASTs, `SourceFile`,
    `Diagnostic` and walkers.
  - `@lipi-js/compiler-parser`: the template lexer and parser (elements,
    void/self-closing rules, raw-text elements, entities, comments, every
    binding form, `@if`/`@else if`/`@else`, `@for`/`@empty`,
    `@switch`/`@case`/`@default`, `@let`) and the expression lexer and
    parser (binding and action modes).
  - `@lipi-js/compiler`: `parseTemplate`, `parseExpression`,
    `formatDiagnostic`.
- **Diagnostics:** 32 codes (`LIPI-1001`…`LIPI-1309`), all documented in
  [docs/template-grammar.md](docs/template-grammar.md) and covered by
  invalid-template fixtures that assert code, message and exact span.
- **Testing:**
  - 240 parser/compiler tests, including AST outlines with spans, a
    snapshot of the STEP 0 example template, and an expression precedence
    table.
  - A randomised robustness test over 2,000 generated templates: the parser
    never throws, and every span is in bounds and nested inside its parent.
- **Performance** (measured on an Intel i5-7400 with Node 22.23, warm, built
  output):
  - typical 94-line template: about 0.18 ms per parse, within the ≤ 1 ms
    budget target;
  - 257 KiB / 1,000-row template: about 42 ms per parse.

  Profiling led to three fixes: lazy offset maps, chunked text building,
  and table-driven operator lexing. The large-template case is still
  GC-bound; this is noted for STEP 15. Vitest bench numbers for that case
  are higher (about 160 ms mean) because they include GC pauses and run
  with fewer warm-up iterations.

- **`[(ngModel)]` and `*directive`** are parsed into dedicated nodes. Their
  meaning arrives in STEP 10 and STEP 8.
- **Deliberate strictness:** there are no implied end tags (for example
  `<p>`/`<li>`). `<script>` is rejected and removed from the AST. A literal
  `@` before a letter must be escaped, as in Angular.

## STEP 5 notes

- **Implemented:**
  - `@lipi-js/runtime`: static templates, every binding kind, `listen`,
    views, `ifBlock`, `switchBlock`, keyed `forBlock`, `createComponent`,
    and the child `component` instruction.
  - `@lipi-js/platform-browser`: `bootstrapApplication`.
  - `examples/counter`: runnable with Vite dev and build.
- **Changes to earlier packages:**
  - `@lipi-js/reactivity/internal`: `addDisposeHook`, which runs first on
    permanent disposal but not on effect re-runs.
  - `@lipi-js/core`: `ngOnDestroy` now runs whenever a component's scope is
    disposed, including through a parent view, and always before its
    effects. `defineComponent(type, metadata, { render })` carries the
    compiled template. Components without one fail with `LIPI-R102`.
- **Tests:**
  - jsdom unit tests per instruction, with DOM-write counts checked by a
    `MutationObserver` (no write when a value is unchanged; a 2-row swap in
    1,000 rows adds at most 2 nodes; clear-all takes ≤ 2 mutation records);
  - a seeded 500-step random `@for` test checking order, row identity,
    index/count and cleanup;
  - **real-browser tests** (`pnpm test:browser`, part of `pnpm verify`) in
    headless Chrome via Vitest browser mode and Playwright, using the
    locally installed Google Chrome, so no browser download is needed. They
    cover the counter example with real clicks, real typing, computed
    styles and a 1,000-row list.
- **Counter example bundle:** 22.5 kB minified, 8.1 kB gzip (Vite 8
  production build). Nothing has been optimized for size yet. For example,
  runtime metadata validation pulls in the selector parser; compiled
  definitions can skip it (STEP 6/12). No performance claims: rendering
  benchmarks come in STEP 15.
- **Deferred, with a reason:** key-event modifiers, plain-field change
  tracking (ADR-006) and dev-mode warnings need the compiler (STEP 6).
  Sanitization is STEP 14.

## STEP 6 notes

- **Implemented:**
  - `compiler-analysis`: scopes, component matching, `LIPI-2xxx` checks;
  - `compiler-optimizer`: whitespace, comments, text merging, constant
    folding;
  - `compiler-codegen`: static templates, node walking, instructions, CSS
    scoping, `LIPI-3xxx` checks;
  - `@lipi-js/compiler`: static metadata reading through the TypeScript API,
    cross-file component resolution, `templateUrl`/`styleUrl` inlining,
    decorator replacement with source maps, and the `lipi()` Vite plugin.
- **Runtime/core additions:**
  - plain-field refresh through a render context, plus public
    `markForCheck()` (ADR-006, refined by ADR-020);
  - key modifiers, `javascript:` URL neutralization, two-way helpers;
  - scoped-style injection with `Emulated`, `None` and `ShadowDom`.
- **Examples:**
  - `counter` is now compiled from `.html`/`.css` files;
  - new `todo` app: child components via an attribute selector,
    inputs/outputs, `model()` two-way binding, `@for`/`@empty`/`@if`/`@let`,
    `#ref`, `(keydown.enter)`, host class binding, scoped styles.
  - Production builds: counter 22.5 kB min / 8.1 kB gzip, todo 31.1 kB min /
    11.2 kB gzip. These are measured; nothing is size-optimized yet.
- **Tests:**
  - 16 integration tests compile real fixtures and run them in jsdom, covering
    every binding kind, every block and context variable, `@let`, refs,
    plain-field refresh, `markForCheck`, child components with two-way
    binding, whitespace, the three encapsulation modes and URL safety;
  - 39 compiler tests: every 2xxx/3xxx diagnostic, metadata errors,
    cross-file resolution, and a snapshot of the generated counter code;
  - CSS-scoping, optimizer, helper and selector-consistency tests;
  - 11 real-browser tests for the two apps.
- **Decisions:** ADR-019 (compiler copy of the selector parser, with a
  consistency test) and ADR-020 (refresh subscription rule).
- **Not done in STEP 6**, documented in docs/template-grammar.md §9.10:
  template type-checking, content projection, and inputs inherited from base
  classes in compiler matching.

## STEP 7 notes

- **Implemented in `@lipi-js/di`:**
  - `InjectionToken` (optionally with `providedIn` + `factory`);
  - `@Injectable({ providedIn })`;
  - `inject()` with `optional`/`self`/`skipSelf`/`host`, and
    `runInInjectionContext`;
  - all provider kinds, plus `multi` and overrides;
  - root, environment and node injectors; lazy root services;
  - `DestroyRef`, and `ngOnDestroy` of created instances;
  - cycle and missing-provider errors that name the resolution path.
- **Integration:**
  - `@Component({ providers })` (validated in core, passed through verbatim
    by the compiler, whose imports are kept);
  - each component gets a node injector; construction runs in its injection
    context;
  - child injectors chain to the parent component (the compiled
    `component()` call passes `context.injector`);
  - `bootstrapApplication(App, { providers })` creates the root injector;
  - `app.destroy()` destroys services;
  - component-provided services are destroyed with the component, after
    `ngOnDestroy` and before its effects.
- **Bug found while testing:** `useExisting` aliases recorded the aliased
  instance as their own. That could call `ngOnDestroy` twice, or let a child
  injector destroy its parent's instance. Fixed, with a regression test.
- **Tests:** 23 DI unit tests, 6 component-DI tests in core, 3 integration
  tests with compiled fixtures (per-component instances shared by
  descendants, sibling isolation, services destroyed with an `@if` branch,
  bootstrap overrides), and a compiler providers test. The todo example now
  keeps its state in a `providedIn: 'root'` `TodoStore`, and its browser
  test checks this.
- **Deliberate differences from Angular:** `inject()` only works during
  construction (as in Angular), not in lifecycle hooks. There are no
  constructor-parameter injection decorators (ADR-004). Node injectors exist
  per component only, until directives arrive (STEP 8).

## STEP 8 notes

- **Implemented:**
  - `@Directive` (selector, exportAs, providers), with element injectors
    that chain along the DOM;
  - `ElementRef`, `TemplateRef`, `ViewContainerRef` (create, insert, move,
    detach, remove, clear), and `EmbeddedViewRef` with reactive contexts;
  - `@Pipe` (pure: memoized and untracked; impure);
  - `<ng-template>` with `let-` variables, `*` microsyntax desugaring, and
    flattening of `<ng-container>`;
  - content projection: `<ng-content select>`, compile-time slot
    assignment, content owned by the parent and kept across hide/show;
  - `@lipi-js/common`: NgIf, NgFor, NgClass, NgStyle,
    NgSwitch/Case/Default, NgTemplateOutlet; and the pipes uppercase,
    lowercase, titlecase, json, slice, keyvalue, number, percent, currency
    and date (via `Intl`, `LOCALE_ID`).
- **Package metadata (ADR-021):** the compiler now resolves declarations
  from packages through `lipi-metadata.json`. `@lipi-js/common` ships one,
  generated by `extractPackageMetadata()` and checked by a test.
- **Problems found while building:**
  - Vitest's persistent module cache served stale compiled fixtures, which
    hid a real codegen regression (elements with only DOM bindings lost
    their node variables). The cache is now disabled (ADR-022) and the
    regression is fixed.
  - Output listeners were subscribed after initialization, so values
    emitted while inputs were applied were lost. Listeners are now
    subscribed right after construction.
  - `*ngFor`'s desugared template lacked the `ngFor` attribute that its
    selector needs.
  - Directives referencing later templates (`else other`) hit a temporal
    dead zone; TemplateRefs are now hoisted.
- **Tests:** 13 integration tests on compiled fixtures (attribute
  directive with service injection, outputs and exportAs; every built-in
  directive; pipes, including memoization counts and destroy; projection
  slots, parent bindings and state kept across hide/show); plus
  ViewContainerRef and context tests, directive/pipe metadata tests, pipe
  formatting tests, 7 new compiler tests, and the metadata sync test.
- **Simplifications (documented in docs/template-grammar.md §9.14):**
  - no directive `host` metadata;
  - directives on the same element can't inject each other (lifted in
    STEP 10);
  - `ViewContainerRef` only on `<ng-template>`;
  - `NgFor` reorders by plain moves.

## STEP 9 notes

- **Implemented (`@lipi-js/router`):**
  - route configuration with validation (`LIPI-RT001`): `path` with
    `:params` and `**`, `pathMatch`, `component`/`loadComponent`,
    `children`/`loadChildren`, `redirectTo` with parameter substitution,
    `data`, `resolve`, the four guard kinds, and route `providers`;
  - a backtracking matcher, componentless and empty-path routes, and
    parameter and data inheritance (`emptyOnly` or `always`);
  - `Router`: `navigateByUrl`, `navigate` with relative commands,
    `createUrlTree`, `isActive`, the `url`/`navigated`/`navigating` signals,
    nine navigation events, and cancellation of superseded navigations;
  - `ActivatedRoute` with signals; routes and components are reused when
    only parameters change (ADR-024);
  - functional guards (`canActivate`, `canActivateChild`, `canDeactivate`
    with the component instance, `canMatch`) and resolvers, in the route's
    injection context; guard redirects keep blocked URLs out of the
    history;
  - lazy `loadComponent`/`loadChildren` (default exports too, cached,
    retried after a failure). The example's lazy page builds as a separate
    chunk;
  - `BrowserHistory` (with `<base href>`), `HashHistory`, `MemoryHistory`;
    back/forward; a cancelled back navigation restores the URL;
  - `RouterOutlet` (nested outlets, `(activate)`/`(deactivate)`),
    `RouterLink` (`href`, modified-click handling, relative links) and
    `RouterLinkActive` (same element or descendants, `aria-current`).
- **Changes to earlier packages:**
  - `@lipi-js/di`: node injectors can name an `environment` injector
    (ADR-023, `LIPI-DI008`), for route providers.
  - Compiler analysis: an element is known when a directive selects it by
    name, so `<router-outlet>` is valid (fixed `LIPI-2001`).
  - Codegen: object literals are emitted in parentheses. Before,
    `[x]="{ exact: true }"` produced `() => { "exact": true }`, a block body
    (a STEP 8 bug found by the router fixture).
  - `tools/scripts/package-metadata.ts` regenerates every package's
    `lipi-metadata.json`, and the sync test covers all of them. The
    generated files are excluded from Prettier.
- **Problems found while testing:**
  - An error thrown while creating the routed component left the
    navigation promise unsettled. It now rejects and emits
    `NavigationError`. The regression test was confirmed to time out
    without the fix.
  - `new UrlTree(['', 'evil.test'])` would have serialized to the
    protocol-relative `//evil.test`. `UrlTree` now drops empty segments, as
    `parseUrl` already did.
  - After the router was destroyed, navigating to the current URL still
    resolved `true`.
- **Tests:** 59 router unit tests (URLs and encoding, validation, matching,
  redirects, commands, the navigation pipeline, guards, resolvers, lazy
  loading, route injectors, history backends under jsdom), 15 integration
  tests on compiled templates, 4 DI tests, 2 compiler tests, and 6
  real-browser tests on `examples/router` (links, nested routes, back and
  forward, lazy chunk, guard redirect and login, not-found).
- **Not included (documented in the router README):** named and auxiliary
  outlets, matrix parameters, custom matchers, route titles, scroll
  restoration, `skipLocationChange`, reload-on-same-URL, and route reuse
  strategies.

## STEP 10 notes

- **Prerequisites in earlier packages:**
  - **Same-element directive injection** (ADR-025): the runtime registers
    every directive of an element as a lazy factory on its element
    injector, so directives inject each other in any order (cycles:
    `LIPI-DI002`). A directive's own injector is merged with its element for
    `self`/`skipSelf`/`host` (new DI option `mergeWithParent`), as in
    Angular. Directives' `providers` are registered once, on the element
    (before, each directive also got a private copy).
  - **Host component:** when an element has a component and directives,
    the directives' `ngAfterViewInit` runs after the component is created,
    and the component is injectable on the element (by class, and as the
    internal `HOST_COMPONENT`). This is how `ngModel` finds a custom
    control's `NG_VALUE_ACCESSOR`.
  - **`forwardRef`** in `@lipi-js/di`/`@lipi-js/core`, for providers that name
    their own class.
  - **`Injector.get(token, { optional: true })`** is typed `T | null`.
  - **Declaration groups** (ADR-026): `imports: [FormsModule]` expands an
    exported `const` array of declarations (nested groups, files and package
    metadata); duplicates are removed.
- **`@lipi-js/forms`** (ADR-027):
  - `FormControl`, `FormGroup`, `FormArray` with signal state, typed values,
    sync validators as `computed()`, and async validators with
    `AbortSignal`, `PENDING` and stale-run cancellation;
  - `Validators` (required, requiredTrue, email, min, max, minLength,
    maxLength, pattern, compose, nullValidator);
  - accessors for text, number, range, checkbox, radio, select (with
    `[ngValue]`) and select multiple; IME composition handling; no echo
    writes from view changes; `ControlValueAccessor` for custom controls;
  - reactive directives (`[formGroup]`, `formGroupName`, `formArrayName`,
    `formControlName`, `[formControl]`) and template-driven ones (`ngForm`,
    `[(ngModel)]`, `ngModelGroup`), validator attributes, `updateOn`
    (change/blur/submit), status classes, `novalidate`, submit and reset.
- **Bugs found and fixed:**
  - **`@if`/`@for`/`@switch` bodies used the component's injector**, not the
    enclosing element's, so directives inside blocks couldn't inject
    ancestor directives (a STEP 8 bug; `formControlName` in an `@for`
    exposed it). The regression test was confirmed to fail without the
    fix.
  - A component importing both `FormsModule` and `ReactiveFormsModule`
    matched the shared accessors twice per element. The compiler now dedupes
    scope entries, and the runtime ignores duplicate directive types.
  - Base-class constructors that created effects read subclass fields and
    inputs before they existed. Forms directives now create effects in
    `ngOnInit`.
- **Tests:** 26 model/validator unit tests, 13 forms integration tests on
  compiled templates (every accessor, both directions, echo guard, status
  classes, submit/reset, disabled, `ngModel` with signals and fields,
  validator attributes, standalone, `updateOn` blur/submit, IME, a custom
  control with `ngModel` and `[formControl]`), 3 same-element/block
  injection tests, 2 DI tests, 3 compiler tests, and 6 real-browser tests
  on `examples/forms` (typing, async check, number input, cross-field rule,
  dynamic array, radios and custom control, a template-driven form with
  `select multiple`).
- **Not included (documented in the forms README):** `FormBuilder`,
  `FormRecord`, `valueChanges`/`statusChanges` Observables (signals replace
  them), and `emitEvent: false`.

## STEP 11 notes

- **Implemented (`@lipi-js/http`, ADR-028):**
  - `HttpClient` on `fetch` with `get`, `post`, `put`, `patch`, `delete`,
    `head`, `options`, `request` and `send`, returning Promises. Return types
    follow `observe` and `responseType` (json, text, blob, arraybuffer);
  - immutable `HttpRequest`, `HttpHeaders` (case-insensitive) and
    `HttpParams`, plus `HttpContext`/`HttpContextToken`; body serialization
    and content-type detection;
  - errors: `HttpErrorResponse` for error statuses (parsed JSON or text
    body), network failures and timeouts (status 0), and unparsable 2xx JSON.
    Aborts reject with the signal's reason, including while the body is
    still streaming. The XSSI prefix is removed;
  - functional interceptors in an injection context (order, retries, short
    circuits, context tokens);
  - XSRF protection: same-origin state-changing requests only, run after the
    interceptors, configurable or off;
  - `httpResource()` (+ `.text`, `.blob`, `.arrayBuffer`), built on
    `resource()`: reloads on signal changes, aborts outdated requests, and
    exposes `statusCode()`/`headers()`, `parse` and `defaultValue`;
  - `@lipi-js/http/testing`: `provideHttpClientTesting()` and
    `HttpTestingController` (`expectOne`, `expectNone`, `match`, `verify`,
    `flush`, `error`, cancellation); `HTTP_FETCH` to replace `fetch`.
- **Example and test server:** `examples/http` (notes list with reactive
  search, create and delete, an interceptor, error and timeout messages).
  Its in-memory `/api/*` server (`examples/http/mock-api.ts`, a Vite
  plugin) also runs inside the browser test server. It sets an XSRF cookie
  and rejects writes without the header, so XSRF is tested end to end.
- **Tests:** 29 unit tests (value types, request cloning and bodies, the
  fetch backend with a fake `fetch`, client methods and types, interceptors,
  XSRF, the testing controller, `httpResource`) and 7 real-browser tests
  against the test server (bodies, params and headers as received, XSRF
  round trip and a 403 without it, error bodies, timeout, aborts before and
  during the body, and the example app).
- **Not included (documented):** progress events (fetch has no upload
  progress), JSONP, and Observable-based APIs.

## STEP 12 notes

- **Implemented (`@lipi-js/cli`, ADR-029):**
  - `lipi new`: a project with the compiler plugin, Vitest, ESLint, strict
    TypeScript, a budget, and a passing spec; `--router` adds a lazy page;
    install with the detected package manager;
  - `lipi serve`; `lipi build` with a size table (raw and gzip, initial,
    shared and lazy) and budgets (`initial`, `bundle`, `anyScript`,
    `anyStyle`, `all`) that fail the build on errors;
  - `lipi generate` for seven schematics, with paths, `--flat`,
    `--inline-template`, `--skip-tests`, `--dry-run`, and no overwrites
    without `--force`;
  - `lipi test` and `lipi lint` run the project's own tools; `lipi analyze`
    (modules per chunk, per-package sizes, duplicates, `--json`);
    `lipi update` (registry versions; no migrations exist yet, and it says
    so);
  - `lipi.config.ts`/`.mjs`/`.js`/`.json`, loaded with Node's own type
    stripping.
- **Package changes:** Vite is a peer dependency of `@lipi-js/cli`, and the
  unused dependency on `@lipi-js/compiler` was removed.
- **CI:** every example has a `lipi.config.json` with budgets set about
  25% (warning) and 50% (error) above its measured initial load. `pnpm
verify` now runs `pnpm build:examples`, which builds each example with
  `lipi build`. Measured initial loads (gzip): counter 10.4 kB, todo
  13.9 kB, router 23.1 kB, forms 22.4 kB, http 16.2 kB. These are sizes,
  not performance claims.
- **Found by the end-to-end test:** generated guards and resolvers failed
  the generated project's own lint rules (unused parameters). The templates
  were fixed.
- **Tests:** 23 CLI unit tests (argument parsing, names, config loading and
  validation, budgets, `new`, `generate` for every schematic, `test`/`lint`
  argument passing, `update` with a fake registry) and a 5-test end-to-end
  suite. It runs the built `lipi` binary: `new --router`, then install
  (linking this repo's packages), then build within budget, a failing
  budget, generating six schematics, then `test` (7 spec files pass),
  `lint`, a type-check of the generated code, `analyze --json`, and `serve`
  answering HTTP.
- **Not included (documented):** CSS preprocessors (the compiler reads
  `styleUrl` files as CSS), multi-project workspaces, `e2e` and `deploy`
  commands, and editing of `package.json` by `update`.

## STEP 13 notes

- **Decision (ADR-030):** the server runs the same compiled render code
  against a small server DOM, rather than a separate string codegen target.
  Parity with the client then holds by construction, and the test checks it.
- **Implemented:**
  - `@lipi-js/platform-server`: a server DOM (parser, serializer with escaping,
    form-state reflection, declarative shadow DOM) and
    `renderApplication(App, { url, document, providers, timeout })`, with
    per-request documents through `AsyncLocalStorage`, waiting for
    stability, status/headers through `RESPONSE_INIT`, and 302 for
    redirecting navigations;
  - `@lipi-js/hydration`: `provideClientHydration()`. The client claims server
    nodes by markers, checks structure, falls back per part on mismatch
    (`LIPI-R201`), sets aside routed hosts for their outlets, and cleans up
    once stable;
  - core: `PendingTasks`, `TransferState`/`makeStateKey`, `PLATFORM`,
    `REQUEST_URL`, `RESPONSE_INIT` (separate modules);
    `ApplicationRef.whenStable()`;
  - reactivity: `resource({ initial })`;
  - router: server history from `REQUEST_URL`, navigations as pending
    tasks, redirect status, and outlet hydration;
  - http: requests as pending tasks, `withHttpTransferCache()`,
    `httpResource()` starting from transferred data, and server-side
    resolution of relative URLs against the configured origin;
  - `@lipi-js/ssr`: the `lipiSsr()` Vite plugin (dev) and
    `createRequestHandler()` (production Node: static files, rendering,
    path-traversal and Host-header protections); `lipi build --ssr`;
  - `examples/ssr`: a routed app with API data, 404 and 302, and a
    production server.
- **Bugs found while building:**
  - Claimed nodes were re-appended after a routed host that the server had
    placed after the outlet, so the outlet didn't find its host. Fixed by
    setting such hosts aside, keyed by the node before them. The real-browser
    test then exposed the same issue inside elements (`<main>` with an
    outlet), which jsdom hadn't covered. Alignment now handles any depth,
    and both shapes are tested.
  - One of my first mismatch tests passed without testing anything (its
    string replacement matched nothing). It now corrupts the HTML for real
    and asserts the warning.
  - `parseDocument` of content without `<html>`, and selector validation on
    empty documents, were wrong in the server DOM.
  - The SSR dev plugin used the wrong origin when Vite had no resolved
    URLs; it now uses the listening address. The http example's mock API
    answered every `/api/*` path, so the users API is mounted first in the
    test server.
- **Size regression caught by the budgets:** the first version put the
  whole hydration session into every app. The counter example's initial
  load went from 10.4 kB to 13.7 kB gzip, over its warning budget.
  Splitting it out (ADR-030, "Cost") brought it to 11.7 kB. Current initial
  loads (gzip): counter 11.7 kB, todo 14.6 kB, router 24.8 kB, forms
  23.2 kB, http 18.4 kB (it was 16.2 kB; transfer cache and task tracking),
  ssr 29.0 kB.
- **Tests:** 8 server-DOM tests, 12 SSR/hydration integration tests, 4
  request-handler tests, 4 core platform tests, 2 resource tests, 1 http
  server-URL test, and 3 real-browser tests of `examples/ssr`. The browser
  tests cover hydration of a data page in Chrome with no refetch and the
  same nodes, client navigation afterwards, listeners on server nodes, and
  404/302 statuses.
- **Not included (documented):** event replay, partial or incremental
  hydration, streaming rendering, and hydration of parts of a page.

## STEP 14 notes (part 1: security, testing)

- **Security (ADR-031):**
  - **Contexts:** the compiler assigns each binding a context. `[innerHTML]`
    and `[srcdoc]` are sanitized; `srcset` candidates are checked
    separately; resource URLs (`<iframe [src]>`, `<embed>`, `<object
[data]>`, `<link>`/`<base> [href]`) require
    `bypassSecurityTrustResourceUrl`. LIPI-2009 now only covers
    `[outerHTML]` and attribute forms.
  - **`sanitizeHtml`:** an allowlist with inert parsing that re-parses until
    stable (mutation XSS), running in the browser and on the server DOM.
  - **`DomSanitizer`** with context-bound trusted values; the Trusted Types
    policies `lipi` and `lipi#unsafe-bypass`.
- **`@lipi-js/testing`:** `render()` fixtures (inputs, queries, text,
  component injection, `whenStable`), `TestBed`
  (configure/override/inject/injector), `cleanup()` (automatic with a
  global `afterEach`), `provideRouterTesting()`, and `navigate()`.
- **Tests:**
  - 23 sanitizer tests (an XSS vector list, mutation-XSS shapes, URLs,
    trusted values);
  - 4 compiled-template security tests (browser and server rendering);
  - 1 compiler context test;
  - 4 real-Chrome tests with Trusted Types enforced (the first proves the
    enforcement is active);
  - 6 `@lipi-js/testing` integration tests (jsdom) and 1 real-browser test
    using it.

## STEP 14 notes (part 2: animations, i18n)

- **`@lipi-js/animations` (ADR-032):**
  - the `animateEnter`/`animateLeave` directives, with CSS classes (waiting
    for end events or the computed duration) or a Web Animation function;
  - a runtime hook delays view node removal until leave animations
    settle; `@for`'s bulk clear is skipped while one is registered;
  - inactive on the server, while hydrating, under reduced motion, and with
    `provideNoopAnimations()`.
- **`@lipi-js/i18n` (ADR-032):**
  - an ICU message subset (parameters, plural with `=N`/categories/`#`,
    selectordinal, select, number, date, quoting) with positioned syntax
    errors;
  - `I18n` with a signal locale, lazy catalogs as pending tasks, a
    fallback locale, and a missing-key handler;
  - the impure `translate` pipe, and `lipi i18n extract`.
- **Bugs found and fixed:**
  - `#` inside a `select` nested in a `plural` printed `#` instead of the
    number.
  - My first `@for` leave test only resolved one of two animations. It now
    checks that every row leaves.
- **Tests:**
  - 4 animation integration tests (enter after insertion, leave keeps
    nodes, `@for` rows, the noop/server/reduced-motion modes) and 2
    real-Chrome tests with CSS `@keyframes` (an element is kept for the
    whole leave animation);
  - 5 message-format tests (English, Russian, Hindi and German plurals,
    ordinals, nested select, numbers, dates, quoting, errors);
  - 5 `I18n` tests and 2 compiled-template tests (locale switch, SSR
    waiting for a lazy catalog);
  - 2 `lipi i18n extract` tests.

## STEP 14 notes (part 3: devtools)

- **`@lipi-js/devtools` (ADR-033):**
  - a runtime hook (null by default) and a registry of live components,
    nested by DOM position;
  - `inspect()` reports signals, inputs, outputs and providers (a new
    internal `Injector.debugTokens()` lists the providers);
  - the router URL; `globalThis.__LIPI_DEVTOOLS__`;
  - an in-page panel (shadow DOM, Ctrl+Shift+L, live tree and details,
    host highlight).
- **Production builds:** a test builds entries using the documented
  `import.meta.env.DEV` guard (static and dynamic import). It checks that
  production output has no devtools code and development output does.
- **Bugs found:**
  - The panel's router lookup ran against destroyed injectors while the app
    was being torn down. It now uses live components only and forgets the
    router when the app is gone.
  - My first build test passed `mode: 'production'` but Vitest's
    `NODE_ENV=test` kept `import.meta.env.DEV` true. The test now sets
    `NODE_ENV` like a real build; without that, the check would have proved
    nothing.
- **Tests:** 6 integration tests (registry, nesting, removal, inspection,
  disable, panel with shortcut/live values/text-only output, route,
  previews), 2 build tests, and 1 real-Chrome panel test.

## STEP 15 implementation plan

**Status: Done (approved 2026-12-10).** Part 1 (2026-12-10) built the suite
with LIPI and vanilla JS. Part 2 (same day) added Angular, React, Vue, Svelte
and Solid, adapted from js-framework-benchmark, and made the full run (15
runs × 9 operations × 7 frameworks, 945 samples, no failures) that produced
[PERFORMANCE.md](PERFORMANCE.md).

Part 2 notes:

- **Solid 2 uses the stable `@solidjs/vite-plugin` 3.0.1** instead of the
  pre-release `vite-plugin-solid` 3.0.0-next.27 proposed for approval: the
  latter only wraps an older pre-release of the same plugin. It needs no Babel.
- **React has no Vite plugin**: Vite compiles JSX itself; the plugin only adds
  Fast Refresh. The Angular app is built by the Angular CLI, like the original.
- **Install scripts stay disabled.** pnpm 11 exits with an error when it skips
  build scripts, so `pnpm-workspace.yaml` lists the four packages pulled in by
  Angular's build tools under `allowBuilds: false`; they use prebuilt binaries.
- **Peer warning:** `@napi-rs/wasm-runtime` (a WebAssembly fallback deep in
  Angular's tooling) wants an older `@emnapi` version; it isn't used on this
  platform.
- **The run records the load average** at start and end, because other work on
  the machine affects timings (it rose from 1.5 to 2.9 during the run, partly
  from Chrome itself on a 4-core CPU).
- **Measured facts about LIPI from this run** (one machine, see PERFORMANCE.md):
  the highest JS heap after creating 1,000 rows of the seven apps (4.86 MB),
  a geometric-mean duration ratio to vanilla JS of 1.16, and 13.5 kB gzip of
  JavaScript. The heap use and the script time of row creation are candidates
  for optimization work after v1.

Part 1 notes (where the result differs from the plan below):

- **Apps are written to a shared contract instead of copied.** The apps live in
  `benchmarks/frameworks/apps/*` as private workspace packages (the root
  workspace, not a separate one, so the LIPI app can use `workspace:*`). All of
  them use `shared/data.ts` (seeded, so every framework gets identical labels)
  and `shared/bench.css` (a small stand-in for Bootstrap). The vanilla app is
  our own; whether the other apps are ported from js-framework-benchmark
  (Apache-2.0, with attribution) is decided in part 2.
- **CPU throttling is one setting (default 4×)** for the measured click and
  startup, not js-framework-benchmark's per-operation values; warm-ups run
  unthrottled.
- **Every sample checks the DOM result exactly** (row count, affected ids and
  labels, the one selected row). `--check` runs that verification alone; the
  integration test `tests/integration/bench-runner.spec.ts` runs it for LIPI and
  vanilla on every `pnpm test`.
- **PERFORMANCE.md is at the repository root**, the raw results in
  `benchmarks/frameworks/results/results.json`. Both are generated, so both are
  excluded from Prettier.
- A trial run (3 runs) confirmed the pipeline end to end; its output was
  deleted, as it was not a full run with all frameworks.

1. **Benchmark app per framework:** implement the
   [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark)
   operations (create 1,000 / 10,000 rows, replace all, update every 10th,
   select, swap, remove, append, clear) in LIPI. Next to it, use the
   benchmark's own reference implementations for Angular, React, Vue,
   Svelte, Solid and vanilla JS, pinned to exact versions in a separate
   `benchmarks/frameworks` workspace (dev-only dependencies, never part of
   any LIPI package).
2. **Runner:** Playwright with the installed Chrome, CPU throttling as in
   js-framework-benchmark. Each operation is measured from the click to the
   end of the next paint (trace events), with warm-up runs and N measured
   runs per framework and operation. The order is randomized between
   frameworks. Medians, means and 95% confidence intervals are reported.
3. **Also measured:** memory after operations (heap via CDP), bundle size
   (gzip, as built for production), and startup (first paint after load).
4. **`PERFORMANCE.md`** is generated only from the result files. It records
   the machine, OS, Chrome version, framework versions, run counts and the
   exact command. It contains no statement that isn't backed by a number in
   the results, including cases where LIPI is slower.
5. **Reproducible:** one command (`pnpm bench:frameworks`) runs everything.
   The raw results (JSON) are committed next to `PERFORMANCE.md`.

Note: the reference implementations need their frameworks installed from
npm (dev-only, in the benchmarks workspace). This adds dependencies
outside the packages, which I will list for approval before installing.

## STEP 16 implementation plan

**Status: done (approved 2026-12-11).** v1.0 is
not released: the remaining blockers are in
[RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md#blockers). Three parts, with a
report after each:

1. **Audit** of the 18 release checks (builds, strict types, unit,
   integration and E2E tests, CLI, examples, exports, production builds, SSR,
   hydration, security, docs, error messages, API consistency, versioning,
   changelog, publishing). Each check gets evidence (the command and its
   result) in [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md); bugs found are fixed
   with tests. Error messages and public exports are reviewed as complete
   lists, not by sampling.
2. **Documentation set:** GETTING_STARTED.md, INSTALLATION.md,
   API_REFERENCE.md (generated from the packages' type declarations, with a
   test that keeps it in sync), SECURITY.md and CHANGELOG.md; README,
   ARCHITECTURE, CONTRIBUTING and ROADMAP brought up to date. **Done:**
   also docs/errors.md (generated error reference); see "Fixed in part 2"
   in RELEASE_CHECKLIST.md.
3. **Publishing configuration** (nothing is published): lockstep versions,
   a release script that checks, versions and packs (`--dry-run` only), a
   `publishConfig` that strips the in-repo `@lipi-js/source` export condition,
   per-package stability labels (no unfinished feature is marked stable), a
   tarball-content test, and the v1.0 checklist with remaining blockers. **Done:** `pnpm release:check`,
   `release:version`, `release:pack` (`tools/scripts/release.ts`; there is no
   publish command), and `tests/e2e/packages.spec.ts`, which installs the
   tarballs into a new project. The compiler stages are published as
   _internal_ packages.

Known blockers before starting:

- **The `@lipi` npm scope already exists** (the registry knows the `lipi`
  organization; it has no public packages). Publishing needs its owner's
  access, or another scope. (Resolved 2026-12-11: packages are published as
  `@lipi-js/*`.)
- **Template type-checking and IDE support** (milestone "12b" below) were
  never built. Template expressions are not type-checked against component
  classes.
- **No git history or remote repository**: package `repository` fields and
  links need a URL.

## Milestone 12b implementation plan

**Status: in progress (started 2026-12-11).** It closes gap 3 below and
release blocker 2. Two parts, with a report after each:

1. **Template type-checking.** For each component the compiler generates a
   type-check method (a "type-check block") inside the component class, in a
   virtual copy of the file, and type-checks the whole project with
   TypeScript. Errors in the generated code are mapped back to the template
   and reported as `LIPI-2030`. Checked: every expression against the
   component class, `@if` narrowing and aliases, `@for` item and context
   types, `@switch` cases, `@let`, pipes' `transform` arguments, component
   and directive inputs (including static attributes and `[(x)]`), `$event`
   of outputs and DOM events, and template references. `lipi check` reports
   TypeScript and template errors; `lipi build` runs it first. **Done:**
   `checkProject()` in `@lipi-js/compiler`, `lipi check`, `lipi build`
   (`--no-type-check` to skip), ADR-035, template-grammar §10. The whole
   repository (79 templates) type-checks without errors; two false
   positives found on the way were fixed at the source (`NgFor`'s
   `trackBy` type, `NgModel`'s `ngModelChange` type). Output field names
   were added to package metadata (`outputFields`) to type `$event`.
2. **Language service** (editor support). **2a done:** `@lipi-js/language-service`,
   a library and an LSP server (`lipi-language-server`, stdio, no new
   dependencies) built on the type-check blocks: diagnostics from unsaved
   text in `.html` and inline templates, hover, go-to-definition (class
   members and template declarations) and completion (also after an
   unfinished `user.`). **2b (experimental):** a VS Code extension in
   `editors/vscode` (private, not published) that starts the workspace's
   server. It depends on `vscode-languageclient` (editor-only; no framework
   package depends on it), added under the owner's general go-ahead for the
   audit work. Only its server lookup is unit-tested; it has not been run
   inside VS Code in the repository's checks, and Marketplace publishing is
   not set up.

## Gaps in the original step plan (resolved here)

1. **Steps 5 and 6 need a compiler-to-test bridge.** ADR-002 means components
   can't be mounted from templates without compilation. A minimal Vite/Vitest
   plugin therefore moves into STEP 6, and STEP 12 extends it.
2. **Style encapsulation** isn't scheduled by any step. It is assigned to
   STEP 6, because `styleUrl` is part of the first slice.
3. **Template type-checking and IDE support** aren't scheduled. Proposed
   placement: a post-STEP 12 milestone ("12b — type-check blocks + language
   service").
4. **Content projection** (`<ng-content>`) isn't scheduled by any step.
   Proposed: STEP 8, alongside directives and `TemplateRef`/`ViewContainerRef`.
5. **`*ngIf`/`*ngFor` (STEP 8)** depend on `TemplateRef`/`ViewContainerRef`.
   These are part of the STEP 5 runtime design, and their public API ships in
   STEP 8.
6. **`[(ngModel)]`** is parsed in STEP 4, but only gets semantics in STEP 10.
   Until then the compiler reports "unknown two-way target".

## Out of scope for v1 (candidates later)

NgModules, JIT compilation in the browser, zone.js support, Web Worker
rendering, native mobile, an RxJS-first API, and IE/legacy browsers.

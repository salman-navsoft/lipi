# Changelog

All notable changes to the `@lipi-js/*` packages. The packages are versioned
together (one version for all). The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/) from 1.0.0 on.

## [Unreleased]

## [0.1.0] - 2026-12-11

Nothing has been published yet. This section describes the first release.
Known limitations are listed in [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md)
and in each package README.

### Added

- **Template type-checking** (`lipi check`, and `lipi build` before
  building): template expressions, blocks, pipes, inputs, outputs and
  references are type-checked against the component classes; errors are
  reported as `LIPI-2030` in the template.
- **Editor support** (`@lipi-js/language-service`): a Language Server
  Protocol server (`lipi-language-server`) and library with template
  diagnostics as you type, hover, go-to-definition and completion.
  An experimental VS Code extension (`editors/vscode`, not published)
  starts the workspace's server.

- **Reactivity** (`@lipi-js/reactivity`, re-exported by `@lipi-js/core`):
  `signal`, `computed`, `effect`, `batch`, `untracked`, `resource()` with
  abort and race handling; glitch-free, synchronous propagation.
- **Components** (`@lipi-js/core`): standard-decorator `@Component`,
  `@Directive`, `@Pipe`, `@Injectable`; signal inputs (`input`,
  `input.required`, transforms, aliases), `output`, `model`; lifecycle hooks;
  `ElementRef`, `TemplateRef`, `ViewContainerRef`; content projection;
  scoped styles.
- **Dependency injection** (`@lipi-js/di`): hierarchical injectors,
  `InjectionToken`, class/value/factory/existing and multi providers,
  `inject()` with options, `DestroyRef`, `forwardRef`.
- **Template compiler** (`@lipi-js/compiler`): its own parser and analyzer,
  `@if`/`@for`/`@switch`/`@let` blocks, bindings and events, pipes,
  compile-time errors with codes and hints, a Vite plugin (`lipi()`), and
  output that updates the DOM directly (no Virtual DOM, no zone.js).
- **Built-ins** (`@lipi-js/common`): `NgIf`, `NgFor`, `NgClass`, `NgStyle`,
  `NgSwitch`, `NgTemplateOutlet`; uppercase, lowercase, titlecase, json,
  slice, keyvalue, number, percent, currency and date pipes.
- **Router** (`@lipi-js/router`): nested routes, parameters, redirects,
  wildcard routes, lazy `loadComponent`/`loadChildren`, guards
  (`canActivate`, `canActivateChild`, `canDeactivate`, `canMatch`),
  resolvers, `RouterLink`, `RouterLinkActive`, navigation events, browser,
  hash and memory history.
- **Forms** (`@lipi-js/forms`): signal-based `FormControl`, `FormGroup`,
  `FormArray`; validators and async validators; reactive and
  template-driven (`ngModel`) directives; value accessors for every native
  control.
- **HTTP** (`@lipi-js/http`): fetch-based `HttpClient`, functional
  interceptors, cancellation and timeouts, XSRF protection, `httpResource()`,
  a testing backend (`@lipi-js/http/testing`).
- **Server rendering** (`@lipi-js/platform-server`, `@lipi-js/ssr`,
  `@lipi-js/hydration`): `renderApplication()` with a server DOM,
  `TransferState`, `PendingTasks`, route-aware rendering with status codes,
  hydration that reuses the server's DOM, a Vite dev plugin and a production
  request handler.
- **Security**: compile-time security contexts, an allowlist HTML
  sanitizer, URL checks, `DomSanitizer`, Trusted Types policies.
- **Testing** (`@lipi-js/testing`): `render()`, `TestBed`, router testing
  helpers.
- **Animations** (`@lipi-js/animations`): `animateEnter`/`animateLeave` with CSS
  classes or Web Animations.
- **i18n** (`@lipi-js/i18n`): ICU messages (plural, select), a `translate`
  pipe, runtime locale switching, `lipi i18n extract`.
- **Devtools** (`@lipi-js/devtools`): an in-page component inspector, removed
  from production builds.
- **CLI** (`@lipi-js/cli`): `new`, `serve`, `build` (size report and budgets,
  `--ssr`), `generate`, `test`, `lint`, `analyze`, `update`, `i18n extract`.
- **Documentation**: [GETTING_STARTED.md](GETTING_STARTED.md),
  [INSTALLATION.md](INSTALLATION.md), [API_REFERENCE.md](API_REFERENCE.md),
  [docs/errors.md](docs/errors.md), [SECURITY.md](SECURITY.md),
  [PERFORMANCE.md](PERFORMANCE.md) (measured, one machine).

### Security

Found and fixed in the pre-release audit (none of this was ever published):

- **SSR request targets** (`@lipi-js/ssr`): `GET http://other.host/…`,
  `//other.host/…` or `/\other.host/…` could make the server render (and
  fetch data for) a URL on another host. Only path targets are accepted
  now (others get 400); the dev middleware applies the same rule.
- **SSR page shell**: `/index.html/`, `/%69ndex.html` or `//index.html`
  served the unrendered `index.html`.
- **SSR serializer** (`@lipi-js/platform-server`): attribute values inside
  `<noscript>`/`<iframe>`/`<noembed>`/`<noframes>`/`<xmp>` could end the
  element in the browser (`</noscript><img onerror>`), also from sanitized
  `[innerHTML]`; `</style>` in bound text or component CSS could end its
  `<style>`; SVG `<style>` text was not escaped. `<` and `>` are now
  escaped in attributes and comments, and `</style`/`</script` broken up.
- **VS Code extension**: does not run in untrusted workspaces, and refuses a
  server path outside `@lipi-js/language-service`.
- **Documentation**: SECURITY.md now says that templates are trusted code
  (expressions can reach globals) and what the `lipi` Trusted Types policy
  does and doesn't guarantee.

### Fixed

Found in the pre-release audit:

- Compiler: `providers` were copied as text with line breaks removed (a
  `// comment` swallowed the rest; `as`/`satisfies` stayed in the output);
  they are now lowered by TypeScript. A `//# sourceMappingURL=` or
  `__lipi_define_N__(…);` inside a string no longer corrupts the output.
- Compiler: `@let` between text and an interpolation on one line crashed
  at runtime; elements in `@if`/`@for`/`@switch` inside `<svg>` were HTML
  elements; `Infinity`/`NaN` literals compiled to `null`; arrow
  parameters named `$$…` could shadow generated code (now an error);
  invalid `lipi-metadata.json` threw instead of reporting a diagnostic;
  `:host-context()` and unquoted `url(…)` containing `}` broke style
  scoping. More HTML the browser rearranges is reported (elements in the
  wrong place in tables, nested `<form>` and `<button>`).
- Teardown: child components are destroyed before their parent (and while
  the services it provides still exist), and no effect runs while a
  component is being destroyed.
- Reactivity: a throwing custom `equal` on a `computed` stopped its effects
  for good; a resource disposed with its owner stayed `loading`.
- `@for`: a row that threw while rendering left rows in the DOM that were
  never removed; duplicate keys removed `@empty`.
- DI: multi-provider instances were never destroyed; component injectors
  destroyed `useValue` objects (often shared).
- Forms: `formControlName`/`formGroupName`/`formArrayName` stayed bound to
  removed or replaced controls; resetting an `ngForm` didn't update
  `[(ngModel)]` models; clearing touched/dirty on a child left ancestors
  touched/dirty; group async validators ran while a child was invalid;
  `min`/`max` treated blank text as 0.
- Router: `canDeactivate` didn't run when a kept route's params changed;
  a later link command containing `/` or `..` changed the path (later
  commands are now literal segments, as in Angular).
- i18n: an earlier, slower `setLocale()` could override a later one;
  `''` inside quoted ICU text was rejected.
- Common: `DatePipe` showed date-only strings (`'2024-03-15'`) a day early
  west of UTC and rejected numeric strings; `yyyy` wasn't padded; `''` in
  patterns; `CurrencyPipe` rejected `'symbol-narrow'` and custom symbols;
  number pipes showed `-0`; `NgSwitch` kept destroyed cases; `NgClass`
  ignored key order.
- HTTP: a POST during server rendering with XSRF protection on threw
  (the server document has no cookies).

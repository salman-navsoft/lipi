# LIPI Framework — Architecture

> This document describes how LIPI is built. It started as the design
> written before any code; each section now describes the implementation,
> and differences from the original design are stated where they matter.
> [ROADMAP.md](ROADMAP.md) has the status of each milestone.

LIPI is a TypeScript-first frontend framework with an Angular-like developer
experience (components, decorators, DI, templates, router, forms, HTTP). It is
built on its own compiler and runtime. The design is shaped by one rule:

**Do as much work as possible at build time, so the browser does as little as possible at run time.**

Templates are compiled ahead of time into direct DOM instructions. Updates are
driven by fine-grained signals. There is no Virtual DOM, no zone.js and no
runtime template compiler in production builds.

The reasons behind each major choice are recorded in
[TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md) (referenced as `ADR-NNN`).

---

## 1. Framework architecture

```
                         BUILD TIME                                    RUN TIME
┌───────────────────────────────────────────────────┐   ┌─────────────────────────────────────┐
│  @lipi-js/cli ──► Vite + @lipi-js/compiler plugin        │   │  app code (compiled)                │
│                    │                               │   │     │ imports                       │
│                    ▼                               │   │     ▼                               │
│  @lipi-js/compiler (facade, TS transform)             │   │  @lipi-js/core  (public API)           │
│    ├─ compiler-parser   template → AST             │   │  @lipi-js/common / router / forms /    │
│    ├─ compiler-ast      node types                 │   │       http / animations / i18n      │
│    ├─ compiler-analysis scopes, matching, checks   │   │     │                               │
│    ├─ compiler-optimizer IR passes                 │   │     ▼                               │
│    └─ compiler-codegen  DOM / SSR / hydrate JS     │──►│  @lipi-js/runtime (instructions)       │
│                                                    │   │     ├─ @lipi-js/reactivity             │
└───────────────────────────────────────────────────┘   │     └─ @lipi-js/di                     │
                                                         │  @lipi-js/platform-browser | -server   │
                                                         └─────────────────────────────────────┘
```

The two halves only meet through **generated code**. The compiler emits ES
modules that import instruction functions from `@lipi-js/runtime`. The compiler
never imports runtime code, and the runtime never imports compiler code
(ADR-003).

### Layers (lowest to highest)

| Layer          | Packages                                                                                                                  | May depend on                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 0. Primitives  | `reactivity`, `di`                                                                                                        | nothing (no deps on each other)                          |
| 1. Core model  | `core`                                                                                                                    | layer 0                                                  |
| 2. Engine      | `runtime`                                                                                                                 | layers 0–1                                               |
| 3. Platforms   | `platform-browser`, `platform-server`, `hydration`                                                                        | layers 0–2 (`hydration` → `platform-browser` is allowed) |
| 4. Features    | `common`, `router`, `forms`, `http`, `animations`, `i18n`                                                                 | layers 0–3 (`router` → `common` is allowed)              |
| 5. Integration | `ssr`, `testing`, `devtools`                                                                                              | layers 0–4                                               |
| Build          | `compiler-ast` → `compiler-parser` → `compiler-analysis` → `compiler-optimizer` → `compiler-codegen` → `compiler` → `cli` | each one only on those to its left; may use `typescript` |

A package may only import from lower layers. `pnpm lint` enforces this with
`tools/scripts/check-layers.ts`, whose layer table mirrors the one above. It also
checks that `package.json` dependencies, `tsconfig.json` project references and
actual `@lipi-js/*` imports agree, and that runtime packages have no third-party
dependencies (ADR-015).

---

## 2. Compiler architecture

### 2.1 Pipeline

```
 .ts source ──► [1] Component discovery (TypeScript AST)
                    │  reads @Component/@Directive/@Pipe/@Injectable metadata statically
                    │  loads templateUrl / styleUrl
                    ▼
 template text ─► [2] Lexer ──► tokens ──► [3] Parser ──► Template AST (+ Expression AST)
                                                         │  source spans on every node
                                                         ▼
                 [4] Analysis: scope resolution, selector matching, binding classification,
                     security contexts, diagnostics
                                                         │  Bound AST
                                                         ▼
                 [5] Lowering ──► Template IR (flat instruction list per view)
                                                         │
                                                         ▼
                 [6] Optimizer passes on IR (static hoisting, constant folding,
                     text merging, dead-binding elimination, reactive classification)
                                                         │
                                                         ▼
                 [7] Codegen: target = dom | ssr | hydrate ──► JS + source map
                                                         │
                                                         ▼
 .ts source ──► [8] TS transform: replace decorators with static definitions,
                    splice generated template functions into the module
```

### 2.2 Package responsibilities (compiler side)

| Package                       | Responsibility                                                                                                                                                                           | Public?    |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `@lipi-js/compiler-ast`       | Node type definitions for templates, expressions and IR, `SourceSpan`, visitors. No logic beyond traversal.                                                                              | Internal   |
| `@lipi-js/compiler-parser`    | Hand-written lexer and recursive-descent parser for templates and expressions. Error recovery, so one pass reports several errors.                                                       | Internal   |
| `@lipi-js/compiler-analysis`  | Scope resolution (`@let`, `@for` locals, `#refs`, component members), directive/component selector matching, element schema (DOM properties and events), security contexts, diagnostics. | Internal   |
| `@lipi-js/compiler-optimizer` | Pure IR → IR passes. Each pass is independent and tested on its own.                                                                                                                     | Internal   |
| `@lipi-js/compiler-codegen`   | IR → JavaScript for the three targets, plus source maps.                                                                                                                                 | Internal   |
| `@lipi-js/compiler`           | Public facade: `compileComponent()`, `compileFile()`, the TS transformer, the Vite plugin, the diagnostic format, `checkProject()` (template type-checking).                             | **Public** |
| `@lipi-js/language-service`   | Editor support on top of the compiler's type-check blocks: diagnostics, hover, definition, completion; an LSP server (`lipi-language-server`).                                           | **Public** |

The `compiler-*` packages are internal: they are published (with
`lipi.stability: "internal"`, at the same version as `@lipi-js/compiler`) only
because `@lipi-js/compiler` depends on them, and applications use
`@lipi-js/compiler` alone. ADR-012 first planned to bundle them; see its
amendment.

### 2.3 Expression handling

Template expressions are parsed by LIPI's own expression parser. This is a
subset of JavaScript (not a sandbox: templates are trusted code) plus pipes (`|`) and safe navigation (`?.`). They
are **compiled to JavaScript at build time**, so no `eval` or `new Function`
runs in the browser, and the framework works under a strict CSP (ADR-008).

During analysis every identifier is resolved statically:

1. template locals (`@let`, `@for` item and `$index` and friends, `#ref`)
2. otherwise a member of the component instance → emitted as `ctx.name`

Globals such as `window` and `Math` are **not** reachable from templates
unless the component exposes them.

### 2.3a Implementation status

The whole pipeline above runs today: `compileFile()` / the `lipi()` Vite
plugin. Two simplifications compared with the diagram:

- Lowering goes straight from the analyzed AST to JavaScript (no separate
  IR yet), because the optimizer passes operate on the template AST.
- Template type-checking runs separately from compilation (`lipi check`,
  `lipi build`): type-check blocks are generated from the analyzed template
  and checked by TypeScript (ADR-035, [template-grammar §10](docs/template-grammar.md#10-type-checking)).

Exact template semantics: [docs/template-grammar.md §9](docs/template-grammar.md).

### 2.4 Parser properties

- A hand-written lexer and recursive-descent parsers. Regular expressions
  only recognize small fixed tokens (numbers, entities, block-parameter
  keywords), never the template structure.
- AST nodes are plain data with `[start, end)` offset spans. Line and column
  are computed on demand from `SourceFile`.
- Expression spans stay exact through entity decoding: decoded text keeps an
  offset map, created only when an entity actually changed the text.
- The parser never throws for invalid input. It reports diagnostics and
  returns a best-effort AST, with at most one error per expression.

### 2.5 Diagnostics

Each diagnostic carries `code` (`LIPI-1xxx` parser, `2xxx` analysis,
`3xxx` codegen), `message`, `file`, `span {start, end, line, col}`, `severity`,
and an optional `hint`. The CLI prints a code frame. The same objects drive
the Vite error overlay.

---

## 3. Runtime architecture

### 3.1 Compiled output (illustrative)

Input:

<!-- prettier-ignore -->
```html
<div>
  <h1>{{ title }}</h1>
  <h2>Count: {{ count() }}</h2>
  <button (click)="increment()">Increase</button>
  @if (count() > 10) { <p>Maximum reached!</p> }
</div>
```

Output shape (simplified):

```js
import { template, bindText, listen, ifBlock } from '@lipi-js/runtime';

const _t0 = template('<div><h1> </h1><h2>Count: </h2><button>Increase</button><!></div>');
const _t1 = template('<p>Maximum reached!</p>');

export function HomeComponent_tpl(ctx, view) {
  const root = _t0(); // one cloneNode(true) for the whole static tree
  const h1 = root.firstChild,
    h2 = h1.nextSibling,
    btn = h2.nextSibling,
    anchor = btn.nextSibling;

  bindText(view, h1.firstChild, () => ctx.title, /*plain field*/ true);
  bindText(view, h2.appendChild(document.createTextNode('')), () => ctx.count());
  listen(view, btn, 'click', () => ctx.increment());
  ifBlock(
    view,
    anchor,
    () => ctx.count() > 10,
    () => _t1(),
  );
  return root;
}
```

Key properties:

- **Static HTML is created by cloning** a pre-parsed `<template>` (one native
  call per static subtree, not one call per node).
- **Each dynamic binding is a separate tiny reactive effect.** It compares
  against the previous value and touches the DOM only when the value changes.
- **No per-component diffing.** A signal write runs exactly the bindings that
  read it.

> The instruction set is implemented in
> `@lipi-js/runtime` under these names: `template`, `bindText`, `bindProperty`,
> `bindAttribute`, `bindClass`, `bindClassMap`, `bindStyle`, `bindStyleMap`,
> `listen`, `ifBlock`, `switchBlock`, `forBlock`, `createComponent` and
> `component`. Component definitions carry the compiled `render(instance)`
> function (`defineComponent(type, metadata, { render })`).
> [packages/runtime/README.md](packages/runtime/README.md) lists every instruction.

### 3.2 Core runtime concepts

| Concept            | Meaning                                                                                                                                                                                                                                            |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **View**           | A unit of rendered DOM: a component's template, or the body of an `@if`/`@for` branch. Owns its reactive scope (effects), its DOM listeners, its child views and a reference to its injector. Destroying a view disposes all of these recursively. |
| **Reactive owner** | Every effect is created under the current view's owner. This gives automatic cleanup with no manual unsubscribe (ADR-005).                                                                                                                         |
| **Anchor**         | A comment node marking where a dynamic block inserts its views.                                                                                                                                                                                    |
| **View range**     | A view is the contiguous sibling range `first…last`. Blocks insert before their anchor, so `template()` puts an empty text node in front of a leading anchor to keep the range stable.                                                             |
| **ComponentDef**   | Static definition generated by the compiler (`selector`, `template fn`, `inputs`, `outputs`, `providers`, `styles`, `factory`). The runtime only ever reads definitions. It never reads decorators.                                                |
| **Instructions**   | Small, tree-shakable functions (`template`, `bindText`, `bindProp`, `bindAttr`, `bindClass`, `bindStyle`, `listen`, `ifBlock`, `forBlock`, `switchBlock`, `createComponent`, …). An application only bundles the instructions its templates use.   |

### 3.3 Change model (signals + plain fields)

Angular developers write both `count = signal(0)` and `title = 'x'`. LIPI
supports both without zone.js (ADR-006):

- **Signal reads** (`count()`) are tracked precisely. Only the bindings that
  read the signal re-run.
- _(See ADR-020 for the implemented form of the next rule.)_
- **Plain field reads** (`title`) are bound to the view's internal _refresh
  signal_. The runtime marks a component for refresh automatically after any
  of its template event handlers runs, after an input changes, or when
  `markForCheck()` is called. This matches Angular's `OnPush` mental model.
  Bindings that read only signals never subscribe to the refresh signal, so
  they cost nothing extra.
- Changing a plain field from asynchronous code (`setTimeout`, `fetch`)
  requires `markForCheck()` or a signal. This is documented, and dev mode warns
  where it can detect it.

### 3.4 Lists

`@for (item of items(); track item.id)` compiles to `forBlock`. This is keyed
reconciliation that reuses views by key and moves the minimum set of nodes,
using a longest-increasing-subsequence algorithm. Common cases get fast paths:
append, clear all, remove only, and single swap. Per-item context (`$index`,
`$first`, `$last`, `$even`, `$odd`, `$count`) is exposed as signals, so a
reorder updates only the bindings that read the index. `track` is **required**,
as in Angular.

### 3.5 Events

Each event binding is one direct `addEventListener`, registered on the view
for cleanup. Event handlers run inside `batch()`, so several signal writes in
one handler produce a single DOM update. Event delegation is not implemented;
it remains a candidate optimization if benchmarks justify it (ADR-011).

### 3.6 Styles

Component styles default to **emulated encapsulation**: the compiler scopes
CSS selectors with a per-component attribute, and the template codegen adds
that attribute to elements. The modes `None` and `ShadowDom` are also
available. Styles are injected once per component type.

---

## 4. Reactive engine architecture (`@lipi-js/reactivity`)

Public API: `signal`, `computed`, `effect`, `untracked`, `batch`, `resource`,
`isSignal`, and the types `Signal<T>`, `WritableSignal<T>`.

### 4.1 Model: push-pull with versioning

- **Signal**: holds a value and a version. A write that changes the value
  (`Object.is` by default; a custom `equal` can be supplied) bumps the
  version and pushes a _dirty_ notification to its subscribers.
- **Computed**: lazy and memoized. On read, it recomputes only if one of its
  sources' versions actually changed. If the recomputed value is equal to the
  old one, downstream nodes are not invalidated. This avoids glitches and
  wasted work in diamond-shaped dependency graphs.
- **Effect**: an eager subscriber. When notified it is placed on the scheduler
  queue, not run inline.
- **Dependency tracking**: a global "active consumer" pointer. Dependencies
  are re-collected on every run, and edges that were not read again are
  removed. This gives dynamic dependencies and stops memory leaking through
  stale edges.
- **Storage**: dependency edges live in intrusive linked lists, not arrays or
  `Set`s, to reduce allocation and GC pressure
  (`packages/reactivity/src/reactivity.bench.ts`).

### 4.2 Scheduling

- Effects flush **synchronously** at the end of the outermost `batch()`. A
  write outside a batch flushes immediately after the write. A new effect
  runs immediately when it is created. This is predictable and easy to test
  (ADR-007).
- Within one flush, effects run in **creation order** (parents before
  children), and an effect disposed during the flush does not run.
- **Loop protection**: if a single flush needs more than 100 passes, LIPI
  throws `LIPI-R001` and names the effects that were still being
  re-triggered (by `debugName`, otherwise by id).
- Writing a signal, or creating an effect, inside a `computed` throws
  (`LIPI-R002`, `LIPI-R003`).
- **Errors** thrown by effects don't stop the flush. The first error (or an
  `AggregateError`, `LIPI-R005`) is rethrown from the write or `batch` that
  triggered it.

### 4.3 Ownership and disposal

`effect()` returns `{ destroy() }` and attaches to the current owner, if
there is one. Disposing an owner disposes its children newest-first, then
runs its own cleanups newest-first. Components and views will be owners,
which is how cleanup becomes automatic. The runtime creates and enters owner
scopes through `@lipi-js/reactivity/internal` (`createOwner`, `runWithOwner`,
`disposeOwner`, `addCleanup`).

**Liveness**: a computed subscribes to its sources only while it is observed
by an effect, directly or transitively. An unobserved computed re-validates
by comparing a global write counter and the source versions, so nothing
keeps it alive.

### 4.4 `resource()`

`resource({ params, loader, defaultValue })` exposes `value`, `status`
(`idle | loading | reloading | resolved | error | local`), `error` and
`isLoading` as signals, plus `reload()`, `set()`, `update()` and `destroy()`.
When `params` changes it aborts the in-flight load through its `AbortSignal`.
Late results are discarded by a request counter and an abort check. The full
transition table is in `packages/reactivity/README.md`.

---

## 5. Component architecture

### 5.1 Authoring API

```ts
import { Component, signal, input, output, inject } from '@lipi-js/core';

@Component({
  selector: 'app-user-card',
  templateUrl: './user-card.component.html',
  styleUrl: './user-card.component.css',
  imports: [BadgeComponent, DatePipe], // standalone by default
  providers: [],
})
export class UserCardComponent implements OnInit, OnDestroy {
  user = input.required<User>(); // signal input
  selected = output<User>(); // output emitter
  expanded = signal(false);
  private users = inject(UserService); // field injection
  ngOnInit() {}
  ngOnDestroy() {}
}
```

- **Standard (TC39) decorators**, not `experimentalDecorators` (ADR-004).
  Because of this, constructor _parameter_ decorators are not supported, and
  injection uses `inject()`.
- **Inputs and outputs are declared with functions** (`input()`,
  `input.required()`, `output()`, `model()`). These are statically
  recognizable by the compiler and type-safe without metadata reflection.
- **Standalone only** in v1. Dependencies are declared via `imports`. There is
  no NgModule equivalent.
- **Input discovery**: `input()`, `output()` and `model()` only work while
  LIPI constructs the component (a _construction context_). Afterwards LIPI
  maps each created input or output to the field it was assigned to.
  The compiler also reads them statically from the class fields, for
  template matching and type-checking.
- **Template scope**: the component itself plus its flattened `imports`.
  Entries that aren't components, directives or pipes are rejected by the
  compiler (`LIPI-2020`), and several components matching one element
  (for example `button` and `button[x]`) are reported as `LIPI-2002`.

### 5.2 AOT and decorator-time behaviour

In a compiled build, the TS transform **removes the decorator** and emits a
static definition:

```js
class UserCardComponent {
  static [COMPONENT_DEF] = defineComponent(UserCardComponent, { selector, … }); // illustrative
}
```

The definition lives in a static property keyed by
`Symbol.for('lipi.componentDef')`. Only a class's _own_ definition counts,
so undecorated subclasses aren't components. Definitions carry a `version`
(`DEFINITION_VERSION`) so the runtime can detect output from a mismatched
compiler (ADR-012).

The runtime `@Component` decorator validates the
metadata and attaches the same definition, so unit tests and tooling work
without compilation. It never compiles templates. Production bundles never
contain the template compiler (ADR-002).

### 5.3 Lifecycle

| Hook                               | When                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------- |
| `constructor` / field initializers | instance creation, inside an injection context                            |
| `ngOnChanges(changes)`             | before `ngOnInit` (if inputs were bound) and whenever bound inputs change |
| `ngOnInit()`                       | once, after the first input values are set                                |
| `ngAfterViewInit()`                | once, after the component's DOM is created and inserted                   |
| `ngOnDestroy()`                    | after child components, the view and the component's effects are disposed |
| `DestroyRef.onDestroy(fn)`         | injectable alternative for services and utilities                         |

`afterRender` / `afterNextRender` from the original design are not
implemented. The hook names are Angular-compatible for familiarity. Each has a TS interface
(`OnInit` and so on).

### 5.4 Component instance creation

`createComponentInstance(type, { inputs, parentOwner })` in
`@lipi-js/core/internal` is DOM-independent:

1. Creates an owner scope (child of `parentOwner`, by default the active
   owner).
2. Constructs the class untracked, inside that owner and a construction
   context.
3. Discovers input/output fields and sets the initial inputs in one batch.
4. Checks required inputs (`LIPI-C014`).
5. Calls `ngOnChanges` (if inputs were bound), then `ngOnInit`.

It returns a `ComponentHandle` (`setInputs`, `subscribe`, `afterViewInit`,
`destroy`). If any step fails, everything is disposed and the error is
rethrown.

The runtime's `createComponent` builds on it. It additionally creates the
node injector, runs the template function under a view owner, inserts the
DOM, and then calls `afterViewInit()`.

---

## 6. Dependency injection architecture (`@lipi-js/di`)

- **Tokens**: a class, or an `InjectionToken<T>`.
- **Providers**: `useClass`, `useValue`, `useFactory` (+ `deps` or `inject()`
  inside the factory), `useExisting`, and `multi: true`.
- **`@Injectable({ providedIn: 'root' })`**: tree-shakable. The provider
  lives on the class itself and nothing has to register it, so unused
  services are removed by the bundler.
- **Two injector hierarchies**, resolved in order:
  1. **Node injectors**: the component and directive `providers` along the
     DOM ancestry of the requesting component.
  2. **Environment injectors**: route-level providers → application providers
     → root → `NullInjector` (which throws `LIPI-DI001 No provider for X` and
     shows the resolution path).
- **`inject(token, { optional, self, skipSelf, host })`** is valid only in an
  injection context: factories, constructors, field initializers, or
  `runInInjectionContext`. Calling it elsewhere throws a clear error.
- **Circular dependency detection**: an "under construction" marker is set
  per token. A cycle throws an error that includes the full chain
  (`A → B → C → A`).
- **Lifecycle**: an injector that owns instances calls `ngOnDestroy` /
  `DestroyRef` callbacks on them when the injector is destroyed. This applies
  to component injectors and route injectors.
- **Performance**: resolution results are cached per injector in a `Map`.
  Node injector lookup walks only views that declared providers. Views
  without providers share their parent's injector reference.

`@lipi-js/di` has no dependency on the DOM or the runtime, so it is usable on its
own.

Every component gets a node injector, which is cheap because records are
created lazily. That way `inject(DestroyRef)` is always scoped to the
component. Elements with directives get an element injector
(`elementInjector` in `@lipi-js/runtime`) that provides `ElementRef` and the
directives' providers; directive instances are registered on it, so
descendants can inject them.

---

## 7. Template syntax and grammar

The authoritative grammar, including binding forms, escaping, every
diagnostic code and the known limitations, is
[docs/template-grammar.md](docs/template-grammar.md). Summary:

```ebnf
template      = { node } ;
node          = element | text | interpolation | block | letDecl | comment ;
element       = "<" tagName { attribute } ( "/>" | ">" { node } "</" tagName ">" ) ;  (* void elements need no close *)
attribute     = staticAttr | propBinding | attrBinding | classBinding | styleBinding
              | eventBinding | twoWayBinding | templateRef | structuralDir ;
staticAttr    = name [ "=" quoted ] ;
propBinding   = "[" name "]" "=" quoted(expression) ;
attrBinding   = "[attr." name "]" "=" quoted(expression) ;
classBinding  = "[class." name "]" "=" quoted(expression) | "[class]" "=" quoted(expression) ;
styleBinding  = "[style." name [ "." unit ] "]" "=" quoted(expression) ;
eventBinding  = "(" name [ "." modifier ] ")" "=" quoted(statements) ;
twoWayBinding = "[(" name ")]" "=" quoted(assignable) ;
templateRef   = "#" name [ "=" quoted(exportAs) ] ;
structuralDir = "*" name "=" quoted(microsyntax) ;
interpolation = "{{" expression "}}" ;
block         = ifBlock | forBlock | switchBlock ;
ifBlock       = "@if" "(" expression [ ";" "as" ident ] ")" "{" template "}"
                { "@else" "if" "(" expression ")" "{" template "}" }
                [ "@else" "{" template "}" ] ;
forBlock      = "@for" "(" ident "of" expression ";" "track" expression
                { ";" "let" ident "=" ( "$index" | "$first" | "$last" | "$even" | "$odd" | "$count" ) } ")"
                "{" template "}" [ "@empty" "{" template "}" ] ;
switchBlock   = "@switch" "(" expression ")" "{" { "@case" "(" expression ")" "{" template "}" }
                [ "@default" "{" template "}" ] "}" ;
letDecl       = "@let" ident "=" expression ";" ;
```

**Expressions**: literals; identifiers; member access `a.b`, `a?.b`, `a[b]`;
calls; unary `! - + typeof`; binary arithmetic, comparison, `&& || ??`;
ternary; array and object literals; arrow functions **only** as call
arguments; pipes `expr | name:arg1:arg2`; non-null `!`.

**Statements** (event handlers only): expressions, assignment
`a = b` / `a.b = c`, and `;`-separated sequences. `$event` is available.

**Not allowed**: `new`, `class`, `function`, increment/decrement, `this`
rebinding, comma operator, template literals in v1, and access to globals.

**Escaping**: a literal `@` is written `&#64;`, and literal `{` `}` are
written `&#123;` `&#125;`.

---

## 8. Package responsibilities and communication

| Package            | Responsibility                                                 | Depends on                      | Public API (stable after v1)                                                                                                                                                   | Internal API                                                        |
| ------------------ | -------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `reactivity`       | Signals engine                                                 | —                               | `signal computed effect untracked batch resource isSignal` + types                                                                                                             | `ReactiveNode`, scheduler, owner hooks for runtime                  |
| `di`               | Injectors                                                      | —                               | `Injectable InjectionToken inject Injector provide* DestroyRef runInInjectionContext`                                                                                          | node-injector protocol used by runtime, injection-context internals |
| `core`             | The single import for app authors                              | reactivity, di                  | `Component Directive Pipe Input/Output fns` (`input output model`), lifecycle interfaces, re-exports of reactivity + di, `ElementRef`, `TemplateRef`, `ViewContainerRef` types | `defineComponent/defineDirective/definePipe`, def types             |
| `runtime`          | DOM instructions, views, blocks, component creation            | core, reactivity, di            | none: **compiler-private**, versioned in lockstep                                                                                                                              | everything                                                          |
| `platform-browser` | `bootstrapApplication`, DOM helpers, sanitizer, `Title`/`Meta` | runtime, core                   | `bootstrapApplication`, `DomSanitizer`                                                                                                                                         | —                                                                   |
| `platform-server`  | Run SSR target code, produce HTML strings                      | runtime, core                   | `renderToString`                                                                                                                                                               | server instruction set                                              |
| `hydration`        | Claim existing DOM instead of creating it                      | runtime, platform-browser       | `provideHydration`, `hydrateApplication`                                                                                                                                       | markers, claim cursor                                               |
| `ssr`              | Route-aware request rendering, data transfer to the client     | platform-server, router         | `renderApplication`, `TransferState`                                                                                                                                           | —                                                                   |
| `common`           | Built-in directives and pipes                                  | core, runtime                   | `NgIf NgFor NgClass NgStyle …`, `DatePipe CurrencyPipe …`                                                                                                                      | —                                                                   |
| `router`           | Routing                                                        | core, runtime                   | `provideRouter Routes RouterOutlet RouterLink Router ActivatedRoute guards`                                                                                                    | matcher                                                             |
| `forms`            | Reactive and template-driven forms                             | core                            | `FormControl FormGroup FormArray FormBuilder Validators NgModel …`                                                                                                             | —                                                                   |
| `http`             | HTTP client on `fetch`                                         | core                            | `provideHttpClient HttpClient HttpInterceptorFn HttpHeaders HttpParams httpResource`                                                                                           | backend                                                             |
| `animations`       | Enter/leave/state transitions                                  | runtime, core                   | `animate.enter/leave` bindings, helpers                                                                                                                                        | —                                                                   |
| `i18n`             | Translation and formatting                                     | core                            | `provideI18n translate`, format functions                                                                                                                                      | —                                                                   |
| `testing`          | TestBed-like utilities                                         | platform-browser, runtime, di   | `TestBed ComponentFixture`                                                                                                                                                     | —                                                                   |
| `devtools`         | Inspection and profiling hooks                                 | runtime, reactivity             | `enableDevtools`                                                                                                                                                               | dev hook protocol                                                   |
| `compiler`         | Compilation facade + Vite plugin                               | compiler-*, `typescript` (peer) | `compile*`, `lipi()` Vite plugin, diagnostics                                                                                                                                  | —                                                                   |
| `cli`              | `lipi` executable                                              | compiler, Vite                  | CLI commands                                                                                                                                                                   | —                                                                   |

**How packages communicate**

- **Compiler → runtime**: only through generated imports of runtime
  instructions and `define*` functions. The runtime instruction set is
  versioned in lockstep with the compiler (ADR-012). The runtime checks a
  compiled-definition version tag in dev mode and reports a mismatch error.
- **Runtime → reactivity**: through a small internal hook surface (create an
  owner, create a render effect, dispose an owner). User code never sees
  these hooks.
- **Runtime → DI**: views hold injector references; `createComponent`
  creates node injectors.
- **Features → core/runtime**: only through public or documented internal
  APIs. Features never reach into another package's private files (enforced
  through package `exports`).
- **devtools**: the runtime calls optional hooks
  (`globalThis.__LIPI_DEVTOOLS_HOOK__`) only in dev builds. A compile-time
  `__DEV__` flag removes these calls from production builds.

---

## 9. Build architecture

- **Monorepo**: pnpm workspaces. Every package is ESM-only with explicit
  `exports` maps and `sideEffects: false` (ADR-010).
- **Package builds**: `tsc --build` with project references emits ESM `.js` +
  `.d.ts` + source maps. No extra bundler is used for libraries until
  publishing needs it (compiler bundling, ADR-012).
- **Application builds**: Vite, with the `@lipi-js/compiler` Vite plugin
  (ADR-009). Vite provides the dev server, HMR transport, Rollup-based
  production bundling, tree-shaking and minification. LIPI owns the
  `.ts`/template transform.
- **Flags**: `__DEV__` is replaced at build time. Dev-only code (warnings,
  devtools hooks, mismatch details) is dead-code-eliminated in production.
- **Targets**: ES2022, evergreen browsers (last 2 versions of Chrome, Edge,
  Firefox and Safari). Node 20+ for tooling and SSR.

---

## 10. Testing architecture

| Level           | Tool                                                      | Location                           | Scope                                                                 |
| --------------- | --------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------- |
| Unit            | Vitest (Node)                                             | `packages/*/src/**/*.spec.ts`      | pure logic: reactivity, DI, parser, optimizer passes                  |
| DOM unit        | Vitest + jsdom                                            | `packages/*/src/**/*.spec.ts`      | runtime instructions, components                                      |
| Compiler golden | Vitest snapshot                                           | `packages/compiler*/test/fixtures` | template → AST/IR/JS snapshots plus error fixtures                    |
| Integration     | Vitest (jsdom), later Vitest browser mode with Playwright | `tests/integration`                | compiler + runtime end-to-end: compile a template, mount it, interact |
| E2E             | Playwright                                                | `tests/e2e`                        | example apps, router, SSR + hydration in real browsers                |
| Benchmarks      | Vitest `bench` (micro), Playwright + tracing (macro)      | `benchmarks/*`                     | see [PERFORMANCE.md](PERFORMANCE.md)                                  |

Rules:

- Every bug fix comes with a regression test.
- Parser and analysis errors are tested through _invalid-template fixtures_
  that assert diagnostic codes and source spans.
- Coverage is reported but not gamed. Critical packages (`reactivity`, `di`,
  `compiler-parser`, `runtime`) target ≥ 90 % line coverage.

---

## 11. Performance strategy

1. **Shift work to build time**: static HTML extraction, resolving
   identifiers, choosing instructions, classifying constant expressions.
2. **No VDOM, no diffing of static content**: clone static templates and bind
   only the dynamic holes.
3. **Fine-grained updates**: a signal write touches only the bindings that
   read it, each guarded by a value comparison.
4. **Allocation discipline in hot paths**: linked-list dependency edges,
   reusing closures per binding, no per-update arrays.
5. **Tree-shakable everything**: instructions as separate functions,
   `providedIn: 'root'`, no side-effectful module top levels.
6. **Lazy loading**: `loadComponent` and `loadChildren` produce separate chunks
   through dynamic `import()`.
7. **Measure first**: optimizations land with a benchmark that shows their
   effect. Performance claims against other frameworks are published only
   with a reproducible methodology ([PERFORMANCE.md](PERFORMANCE.md)).

**Targets** from the original design. They are goals, not results, and CI
does not check them. (Projects check their own size budgets with
`lipi build`; see [packages/cli/README.md](packages/cli/README.md).
Measured sizes are in [PERFORMANCE.md](PERFORMANCE.md).)

| Metric                                 | Target                                                  |
| -------------------------------------- | ------------------------------------------------------- |
| Hello-world production JS (min+gzip)   | ≤ 10 kB                                                 |
| `@lipi-js/reactivity` alone (min+gzip) | ≤ 2.5 kB                                                |
| Template compile time                  | ≤ 1 ms for a typical 100-line template on a dev machine |

---

## 12. Security architecture (summary)

- Text bindings always use `textContent` / `nodeValue`, so they are never
  parsed as HTML.
- The compiler assigns a **security context** to each property and attribute
  binding (`HTML`, `URL`, `RESOURCE_URL`, `STYLE`, `NONE`) from a DOM schema.
  Bindings with a non-`NONE` context are routed through the sanitizer.
- `innerHTML` bindings are sanitized unless the value is explicitly trusted
  (`bypassSecurityTrustHtml`, with Trusted Types support).
- Templates contain no runtime-evaluated strings (§2.3).
- Binding `on*` attributes (`[attr.onclick]`) is a compile error.

---

## 13. Technical risks

| Risk                                                            | Impact                           | Mitigation                                                                                                           |
| --------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Scope: 27 feature areas                                         | Delivery stalls                  | Strict milestones, a vertical slice first (the counter app), features only on top of verified foundations            |
| Template type-checking (Angular's strongest DX feature) is hard | Weak IDE/compile safety          | Type-check blocks checked by TypeScript (ADR-035); the language service is not built yet                             |
| No language service / IDE extension                             | Poor editor experience           | Not started; diagnostics format designed to be reusable by an LSP                                                    |
| Hybrid change model (plain fields) surprises users              | Stale UI                         | Clear docs, dev-mode warnings, signal-first examples                                                                 |
| Standard decorators: no parameter decorators                    | Migration friction from Angular  | `inject()` everywhere; documented in the migration guide                                                             |
| No RxJS                                                         | Angular users expect Observables | Promise/signal-based APIs + a minimal `Subscribable` interop shape; optional RxJS interop package later              |
| Hydration correctness                                           | Mismatches, flicker              | SSR and DOM codegen are produced from the _same IR_; dev-mode mismatch detection; fallback to client render per view |
| Benchmark fairness                                              | Credibility                      | Use the js-framework-benchmark methodology, publish raw data, no claims without data                                 |
| Compiler speed in TS                                            | Slow builds on large apps        | Profile first; cache per file; Rust only if profiling proves a bottleneck (ADR-001)                                  |

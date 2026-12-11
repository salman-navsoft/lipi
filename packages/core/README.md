# @lipi-js/core

The main import for LIPI application code: the `@Component` decorator,
signal-based inputs and outputs, lifecycle interfaces, and the reactivity
primitives (`signal`, `computed`, `effect`, …, re-exported from
`@lipi-js/reactivity`).

> **Status:** components, inputs and outputs, lifecycle hooks, compiled
> templates (via `@lipi-js/compiler`), `markForCheck()` and dependency
> injection (`inject`, `providers`, `@Injectable`) all work. See
> [@lipi-js/di](../di/README.md) for DI.

```ts
import { Component, input, output, model, signal, type OnInit } from '@lipi-js/core';

@Component({
  selector: 'app-user-card',
  templateUrl: './user-card.component.html',
  styleUrl: './user-card.component.css',
  imports: [AvatarComponent],
})
export class UserCardComponent implements OnInit {
  user = input.required<User>();
  compact = input(false, { transform: (v: boolean | '') => v === '' || v === true });
  expanded = model(false); // [(expanded)]="…"
  selected = output<User>();
  clicks = signal(0);

  ngOnInit() {
    console.log(this.user().name); // required inputs are readable from ngOnInit
  }
  select() {
    this.selected.emit(this.user());
  }
}
```

## `@Component` metadata

| Option                     | Type                                            | Notes                                                                                                                                              |
| -------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `selector`                 | `string`                                        | CSS subset: element, `[attr]`, `[attr=value]`, `.class`, `:not(…)`, comma lists. No combinators. Optional for programmatically created components. |
| `template` / `templateUrl` | `string`                                        | Exactly one is required. URLs are resolved by the compiler relative to the component file.                                                         |
| `styles`                   | `string \| string[]`                            | Inline CSS.                                                                                                                                        |
| `styleUrl` / `styleUrls`   | `string` / `string[]`                           | Mutually exclusive.                                                                                                                                |
| `imports`                  | `Component[]` (nestable) or `() => Component[]` | Components usable in the template. Use the arrow form for circular references.                                                                     |
| `encapsulation`            | `ViewEncapsulation`                             | `Emulated` (default), `None`, `ShadowDom`.                                                                                                         |

Unknown options are rejected, which catches typos such as `templateURL`.
Components are standalone. A subclass of a component is a component only if
it has its own `@Component`.

**Decorators:** LIPI uses TC39 standard decorators (ADR-004). Do not enable
`experimentalDecorators`. If you do, `@Component` throws `LIPI-C001`.

## Inputs, outputs and models

| Declaration                                     | Meaning                                                                                       |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `x = input<T>()`                                | Optional input, `undefined` until bound.                                                      |
| `x = input(initial, { alias?, transform? })`    | Optional input with a default.                                                                |
| `x = input.required<T>({ alias?, transform? })` | Must be bound. Reading it during construction throws `LIPI-C011`.                             |
| `x = output<T>({ alias? })`                     | Event: `this.x.emit(value)`.                                                                  |
| `x = model(initial)` / `model.required<T>()`    | Writable input plus an `xChange` output, for `[(x)]`. Only writes made by the component emit. |

Inputs are read-only signals. Declare them only as direct class field
initializers: they are discovered from the instance's fields when LIPI
creates the component. Constructing a component with `new` throws
`LIPI-C010`.

## Lifecycle

`constructor` → `ngOnChanges` (if inputs were bound) → `ngOnInit` →
`ngAfterViewInit` → `ngOnChanges` on later input changes → `ngOnDestroy`.

- Hooks run untracked, inside the component's owner scope.
- Effects created in field initializers, the constructor or hooks are
  destroyed with the component.
- `setInputs({...})` applies several inputs in one batch, with at most one
  `ngOnChanges` call. Unchanged values are omitted from `SimpleChanges`.
- If creation fails (constructor, required inputs, `ngOnChanges`,
  `ngOnInit`), everything created so far is disposed and the error is
  rethrown. `ngOnDestroy` is not called in that case.

## Directives, pipes and view references

- `@Directive({ selector, exportAs?, providers? })`: behavior attached to
  matching elements. It has the same `input()`/`output()`/`model()`,
  lifecycle hooks and `inject()` support as components.
- `@Pipe({ name, pure? })` with `transform(value, ...args)` (`PipeTransform`).
- `ElementRef` (the host node), `TemplateRef`, `ViewContainerRef` and
  `EmbeddedViewRef`. They are injectable in directives; `TemplateRef` and
  `ViewContainerRef` are available on `<ng-template>`.

See [docs/template-grammar.md §9.10–9.13](../../docs/template-grammar.md).

## Security

- **Sanitizing:** `[innerHTML]` and `[srcdoc]` bindings are sanitized, and
  URL bindings are checked (see the template reference, §9.6).
- **`sanitizeHtml(html)`:** the allowlist sanitizer, also usable directly.
  - It removes scripts, event handlers, `style`, `id` and `name`, forms,
    frames, SVG and MathML, and neutralizes unsafe URLs.
  - It re-parses until the result is stable, to defeat mutation XSS.
- **`DomSanitizer`** marks values as trusted for one context, bypassing the
  checks: `bypassSecurityTrustHtml`, `bypassSecurityTrustUrl`,
  `bypassSecurityTrustResourceUrl` (required for `<iframe [src]>` and
  similar). Only use it for values you control.
- **Trusted Types:** LIPI uses the policies `lipi` and
  `lipi#unsafe-bypass`.

## Platform services (server rendering)

| API                                     | Purpose                                                                                                                                                                                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PendingTasks`                          | Work the app waits for. Router navigations and `HttpClient` requests are counted. `add()` returns a "done" function; `run(fn)`, `hasPending()`, and `whenStable()` (resolves once nothing is pending) are also available. Server rendering and hydration use it. |
| `TransferState`, `makeStateKey<T>(key)` | Values the server puts into the page for the browser: `get(key, default)`, `set`, `hasKey`, `remove`, `toJson()` (escaped for a `<script>`). In the browser it is read from `<script id="lipi-state">`.                                                          |
| `PLATFORM`                              | `'browser'` (default) or `'server'`.                                                                                                                                                                                                                             |
| `REQUEST_URL`                           | On the server: the URL being rendered.                                                                                                                                                                                                                           |
| `RESPONSE_INIT`                         | On the server: `{ status, headers }` of the response (inject it optionally).                                                                                                                                                                                     |

Each lives in its own module, so bundles only include what an app uses.

## Internal entry point

`@lipi-js/core/internal` contains `defineComponent`, `getComponentDef`,
`createComponentInstance` (returns a `ComponentHandle`)
and the selector parser/matcher. It is used by the runtime, the compiler
output and testing utilities. It isn't public API.

## Error codes

| Code        | Meaning                                                                 |
| ----------- | ----------------------------------------------------------------------- |
| `LIPI-C001` | `@Component` used with legacy decorators or on a non-class.             |
| `LIPI-C002` | Invalid selector (message includes the position).                       |
| `LIPI-C003` | Invalid `@Component` metadata (missing/conflicting/unknown options).    |
| `LIPI-C004` | `@Component` applied twice to the same class.                           |
| `LIPI-C005` | Class is not a component.                                               |
| `LIPI-C010` | `input()`/`output()`/`model()` used outside component creation.         |
| `LIPI-C011` | Required input read during construction.                                |
| `LIPI-C012` | `input()`/`output()`/`model()` result not assigned directly to a field. |
| `LIPI-C013` | Unknown input or output name.                                           |
| `LIPI-C014` | Required input(s) not provided.                                         |
| `LIPI-C015` | Two inputs or two outputs share a public name.                          |
| `LIPI-C016` | Operation on a destroyed component.                                     |
| `LIPI-C017` | `afterViewInit` triggered twice.                                        |
| `LIPI-C018` | Invalid input/output alias.                                             |
| `LIPI-C019` | Several output listeners threw (`AggregateError`).                      |
| `LIPI-C020` | Subscribing to an output of a destroyed component.                      |
| `LIPI-C021` | `markForCheck()` called with something that is not a live component.    |

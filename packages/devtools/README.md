# @lipi-js/devtools

Inspect a running LIPI application during development: the component tree,
signal values, inputs, outputs, providers and the current route. It works
from code or from the console, and has an in-page panel.

Dependencies: `@lipi-js/core`, `@lipi-js/di`, `@lipi-js/router`, `@lipi-js/runtime`.

```ts
// main.ts — before bootstrapApplication
if (import.meta.env.DEV) {
  const { enableDevtools } = await import('@lipi-js/devtools');
  enableDevtools();
}
```

In production builds `import.meta.env.DEV` is false, so the devtools code
is not bundled. A test builds both ways and checks this, for a dynamic or a
static import.

## Panel

**Ctrl+Shift+L** toggles a panel in the corner of the page:

- the component tree, nested as in the DOM; hovering an item highlights the
  component on the page;
- details of the selected component: selector, inputs, outputs, providers,
  parent, and its signal fields with live values;
- the router's current URL, when the app has a router.

The panel lives in a shadow root (its styles and the app's don't mix).
Values are written as text, never HTML. Change the shortcut with
`enableDevtools({ shortcut: { key: 'd', alt: true } })`, or turn the panel
off with `{ panel: false }`.

## From code or the console

`enableDevtools()` returns the same object it sets as
`globalThis.__LIPI_DEVTOOLS__`:

| Member                                        |                                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `components()`                                | Live components (a signal): name, selector, host, instance, injector, input/output names |
| `find(elementOrInstance)`, `parentOf(record)` | Look up a component and its enclosing component                                          |
| `inspect(elementOrInstance)`                  | `{ name, selector, inputs, outputs, signals, providers, parent }` with current values    |
| `open()`, `close()`, `toggle()`, `isOpen()`   | The panel                                                                                |
| `disable()`                                   | Removes the hook, the panel and the shortcut                                             |

Call it before bootstrapping: components created earlier aren't seen.

## How it works

The runtime calls a hook when a component is created, and again when its
scope is disposed. Without devtools, the hook is `null` and costs one
check. Nothing is recorded on the server.

## Not included

A browser extension, editing of values from the panel, a signal dependency
graph view, profiling and timing, and directive instances (only components
are listed).

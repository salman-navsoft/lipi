# @lipi-js/platform-server

Renders LIPI applications to HTML on the server (Node ≥ 22.18), with
markers that let `@lipi-js/hydration` reuse the DOM in the browser.

Dependencies: `@lipi-js/core`, `@lipi-js/runtime`, `@lipi-js/reactivity`.

```ts
import { renderApplication } from '@lipi-js/platform-server';

const { html, status, headers } = await renderApplication(AppComponent, {
  url: 'https://example.com/users/1', // absolute: relative HTTP requests resolve against it
  document: indexHtml, // the page; must contain the root component's element
  providers: [provideRouter(routes), provideHttpClient(withHttpTransferCache())],
});
```

## How it works

- **The same render code as the browser.** The compiled templates run
  against a small server DOM (`ServerDocument`), so the server and client
  produce the same markup. Each render has its own document:
  `globalThis.document` resolves through `AsyncLocalStorage`, so
  concurrent requests don't mix. Templates are parsed once per process.
- **Waiting for data.** The render waits until the app is stable: no router
  navigation and no `HttpClient` request pending (`PendingTasks`). Your own
  async work can join with `inject(PendingTasks).run(...)`. If that takes
  longer than `timeout` (default 10 s), it fails with `LIPI-S011`.
- **Output.** The full page with component styles in `<head>`, hydration
  markers, and transferred state (`TransferState`, e.g. HTTP responses) in a
  `<script id="lipi-state" type="application/json">`. That JSON is escaped
  so it can't close the script element.
- **Status and headers.** 200 by default. Set them from the app with
  `RESPONSE_INIT`: it exists only on the server, so inject it optionally.
  A navigation that ends on another URL (a `redirectTo` route, or a guard
  redirect) answers 302 with `Location`.

```ts
const response = inject(RESPONSE_INIT, { optional: true });
if (response?.status === 200) response.status = 404; // keep a redirect's 302
```

- **Where code runs.** `inject(PLATFORM)` is `'server'` or `'browser'`.
  Code that needs browser APIs should check it, or run in `afterViewInit`
  and event handlers (which don't run on the server).

## The server DOM

It covers what LIPI's runtime and packages use:

- nodes, text, comments, fragments and `<template>` content;
- attributes, `classList` and `style`;
- the properties `value`, `checked`, `selected`, `disabled` and the other
  common ones, which are serialized as attributes;
- simple selectors (`tag#id.class[attr=value]`, comma lists);
- `innerHTML` with a simple HTML parser;
- open shadow roots, serialized as declarative shadow DOM.

It is not a browser: no layout, no events, no scripts, no combinators in
selectors (`LIPI-S005`). Properties without an attribute form (for example
`el.foo = 1`) are not rendered.

## Error codes

| Code        | Meaning                                                     |
| ----------- | ----------------------------------------------------------- |
| `LIPI-S001` | Invalid tree operation (reference node not a child, cycle). |
| `LIPI-S002` | A node without an owner document (an internal error).       |
| `LIPI-S003` | A second shadow root on one element.                        |
| `LIPI-S004` | Importing an unsupported node type.                         |
| `LIPI-S005` | A selector the server DOM can't evaluate.                   |
| `LIPI-S010` | The page has no element for the root component.             |
| `LIPI-S011` | The app didn't become stable within `timeout`.              |

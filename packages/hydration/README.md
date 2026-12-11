# @lipi-js/hydration

Reuses server-rendered DOM in the browser instead of re-creating it.

Dependencies: `@lipi-js/core`, `@lipi-js/runtime`.

```ts
import { provideClientHydration } from '@lipi-js/hydration';

bootstrapApplication(AppComponent, {
  providers: [
    provideClientHydration(),
    provideRouter(routes),
    provideHttpClient(withHttpTransferCache()),
  ],
});
```

When the page was rendered by `@lipi-js/platform-server`, the application
claims the existing nodes, attaching bindings and listeners to them. The
page doesn't flash, the elements stay the same, and the browser makes no
duplicate data requests when `withHttpTransferCache()` is on. Without
server-rendered content (no `lipi-h` on the root element), the app renders
normally.

## How matching works (ADR-030)

- The server marks dynamic content with comments and attributes:
  - block, container and `<ng-content>` anchors;
  - the start of each view inserted there;
  - component hosts;
  - empty and adjacent text nodes.
- Each template instance on the client claims the server nodes for its
  place: a component host, a block anchor, or a projection slot.
- The structure is checked (node types, element names, children). On a
  mismatch, that part is rendered by the client instead and a warning
  `LIPI-R201` is logged; the rest of the page is still reused.
- Claims are keyed by markers, not by render order. Views rendered later
  (after the client's router navigation, or when data arrives) still find
  their server nodes while the session is open.
- The session ends when the app is first stable (no navigation or HTTP
  request pending). Server nodes the client didn't render are then
  removed, and the markers are cleaned up.
- `httpResource()` starts with the transferred response (status
  `resolved`, no request). A page that loaded data on the server therefore
  doesn't show its loading state in the browser.

## Limits

- **Events before hydration are lost:** clicks and typing before the
  scripts run aren't replayed.
- **The first render must match the server's.** It has to use the same
  data. Use `TransferState` or `withHttpTransferCache()`; without them,
  data-dependent parts render as loading, then update, replacing the server
  nodes (with a warning).
- **Claimed nodes are moved within the document** (in one task, so nothing
  repaints), so focus inside them is lost. An `<iframe>` inside a claimed
  view would reload.
- **No partial or incremental hydration**, and no hydration of parts of a
  page: it is the whole app or nothing.

## Diagnostics

| Code        | Meaning                                                                   |
| ----------- | ------------------------------------------------------------------------- |
| `LIPI-R201` | Server and client structure differ; that part was rendered by the client. |
| `LIPI-R202` | Extra server-rendered nodes were found and removed.                       |

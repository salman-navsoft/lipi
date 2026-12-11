# examples

Example applications, each a workspace package with browser tests. For a new
project of your own, use `lipi new` (see [GETTING_STARTED.md](../GETTING_STARTED.md)).

- [counter/](counter/): the counter from the project brief, compiled from `.html`/`.css` files.
- [todo/](todo/): child components, inputs and outputs, `model()` two-way binding, `@for`/`@empty`, `@let`, refs, key events and scoped styles.
- [ssr/](ssr/): server rendering and hydration: routed pages with data from an API, 404 and redirect statuses, a dev server and a production Node server.
- [http/](http/): HttpClient and httpResource against an in-memory API: reactive search, create and delete, an interceptor, XSRF, error and timeout handling.
- [forms/](forms/): reactive and template-driven forms with sync, async and cross-field validation, a dynamic list and a custom control.
- [router/](router/): routing with nested routes, resolvers, a guard with a login redirect, a lazily loaded page, redirects and a not-found page.

Run `pnpm build` once (the Vite configs load the compiler from its build output), then `pnpm --filter @lipi-js/example-<name> dev`.

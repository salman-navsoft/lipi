# http example

A notes app using `@lipi-js/http` against a small in-memory REST API
(`mock-api.ts`, served by Vite's dev server):

- the list is an `httpResource()` that reloads as you type in the search
  box, and aborts outdated requests;
- adding and deleting notes use `HttpClient`. The API requires the XSRF
  header, which the client adds from the cookie automatically;
- an interceptor (`app.config.ts`) tags API requests;
- validation (400), server (500) and timeout errors are shown as messages.

```bash
pnpm build                                   # once: builds the compiler used by vite.config.ts
pnpm --filter @lipi-js/example-http dev         # http://localhost:5173
```

`vite build` produces the app only. The mock API exists in `vite dev`, so a
production deployment needs a real backend at `/api/*`.

# ssr example

Server rendering with `@lipijs/platform-server` and hydration with
`@lipijs/hydration`:

- pages are rendered on the server, including data from an API
  (`httpResource()`). The browser hydrates them without requesting the
  data again (`withHttpTransferCache()`);
- unknown pages and users answer 404; `/people/:id` redirects (302) to
  `/users/:id`;
- after hydration, the app is a normal client-side app (routing, clicks).

```bash
pnpm build                                  # once: builds the framework packages
pnpm --filter @lipijs/example-ssr dev         # SSR in Vite's dev server (with the users API)
pnpm --filter @lipijs/example-ssr build       # lipi build --ssr → dist/client + dist/server
pnpm --filter @lipijs/example-ssr start       # node server.mjs (PORT, ORIGIN env vars)
```

The users API (`users-api.ts`) only exists in the dev server. The
production server (`server.mjs`) serves the build and renders pages; it
needs a real API for the users pages.

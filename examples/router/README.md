# router example

A small app using `@lipi-js/router`. It shows:

- links with `routerLink`, active styles with `routerLinkActive` and
  `aria-current`;
- nested routes (`/users/:id` inside `/users`), with data from resolvers
  and a route-level service (`UsersService`);
- a detail component that is reused when only the `:id` changes;
- a lazily loaded page (`/about`, built as a separate chunk);
- a `canActivate` guard that sends signed-out users to `/login?next=...`;
- a redirect (`/people/:id` → `/users/:id`) and a `**` not-found page;
- a loading indicator from `router.navigating()`.

```bash
pnpm build                                   # once: builds the compiler used by vite.config.ts
pnpm --filter @lipi-js/example-router dev       # http://localhost:5173
pnpm --filter @lipi-js/example-router build
```

The app uses path URLs (the History API). `vite dev` and `vite preview`
serve `index.html` for every path. Other servers need a fallback to
`index.html`.

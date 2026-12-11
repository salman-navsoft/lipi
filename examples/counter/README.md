# counter example

The counter component from the project brief:
[counter.component.ts](src/counter.component.ts) plus
[.html](src/counter.component.html) and [.css](src/counter.component.css),
compiled by `@lipijs/compiler`.

```bash
pnpm build                                     # once: builds the compiler used by vite.config.ts
pnpm --filter @lipijs/example-counter dev        # http://localhost:5173
pnpm --filter @lipijs/example-counter build
```

Real-browser test: [src/counter.browser.spec.ts](src/counter.browser.spec.ts).

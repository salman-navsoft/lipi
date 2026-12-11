# todo example

A small todo app compiled from real templates by `@lipi-js/compiler`. It shows:

- child components (`li[app-todo-item]` uses an attribute selector);
- inputs and outputs, and two-way binding with `model()` (`[(filter)]`);
- `@for` / `@empty`, `@if`, `@let` and a `#ref`;
- `(keydown.enter)` and host class bindings;
- scoped styles.

```bash
pnpm build                                   # once: builds the compiler used by vite.config.ts
pnpm --filter @lipi-js/example-todo dev         # http://localhost:5173
pnpm --filter @lipi-js/example-todo build
```

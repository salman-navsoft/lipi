# forms example

Two forms built with `@lipi-js/forms`:

- **Sign up (reactive):**
  - validators, including an async "username taken" check that is cancelled while you type;
  - a cross-field password rule on a nested group;
  - a number input, radios, a dynamic list of phone numbers (`FormArray`), a custom 5-star control (`ControlValueAccessor`) and a required checkbox.
- **Newsletter (template-driven):** `[(ngModel)]` with signals, the `required` and `email` validator attributes, and a `<select multiple>`.

```bash
pnpm build                                   # once: builds the compiler used by vite.config.ts
pnpm --filter @lipi-js/example-forms dev        # http://localhost:5173
pnpm --filter @lipi-js/example-forms build
```

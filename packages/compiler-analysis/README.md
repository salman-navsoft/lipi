# @lipi-js/compiler-analysis

> **Internal package.** Published only because `@lipi-js/compiler` depends on it.
> Use `@lipi-js/compiler`; this package's API may change in any release.

Template analysis. It produces `LIPI-2xxx` diagnostics, plus the information
code generation needs:

- **Name resolution:** `@let`, `@for` variables and aliases, `@if (…; as x)`,
  `#refs` (visible across their view), `$event` and arrow parameters.
  Everything else is a component member.
- **Component matching:** selectors are checked against the template scope
  (the component plus its `imports`), using static attributes and binding
  names.
- **Checks:** unknown elements, inputs, two-way bindings, missing required
  inputs, content projection, security (`on*`, `innerHTML`), and features
  that arrive in later steps (pipes, `*` directives, exportAs, forms).

The package also contains the compiler's selector parser. It is a copy of
`@lipi-js/core`'s, because ADR-003 forbids compiler → runtime-side imports
(ADR-019). `tests/integration/selectors.spec.ts` keeps the two in sync.

This is a workspace-internal package. It will be bundled into `@lipi-js/compiler`
(ADR-012).

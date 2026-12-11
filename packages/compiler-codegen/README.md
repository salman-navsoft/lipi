# @lipi-js/compiler-codegen

> **Internal package.** Published only because `@lipi-js/compiler` depends on it.
> Use `@lipi-js/compiler`; this package's API may change in any release.

- `generateTemplate()`: emits, for each view, one static HTML template plus
  a render function that walks to dynamic nodes (`firstChild`/`nextSibling`)
  and attaches `@lipi-js/runtime` instructions. Bindings that read component
  members also read `refresh` (ADR-006). Event handlers call
  `markForCheck()`. URL bindings go through `sanitizeUrl`. HTML that the
  browser parser would rearrange is reported (`LIPI-3001`/`3002`).
- `scopeCss()`: emulated style encapsulation (`[_lipi-c-<id>]` on every
  compound selector, `:host` → `[_lipi-h-<id>]`, recursing into `@media`,
  `@supports`, `@container` and `@layer`).

This is a workspace-internal package (ADR-012).

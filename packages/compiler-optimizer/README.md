# @lipi-js/compiler-optimizer

> **Internal package.** Published only because `@lipi-js/compiler` depends on it.
> Use `@lipi-js/compiler`; this package's API may change in any release.

Pure template-AST passes that run before code generation:

- `removeComments`;
- `collapseWhitespace` (rules in docs/template-grammar.md §9.5);
- `mergeAdjacentText`, which keeps exactly one text node per template text
  node so that static-HTML node paths stay correct;
- `foldConstants`: constant interpolations become static text, and constant
  `[attr.x]` bindings become static attributes.

`optimizeTemplate()` runs them in order. This is a workspace-internal
package (ADR-012).

# @lipi-js/compiler-ast

> **Internal package.** Published only because `@lipi-js/compiler` depends on it.
> Use `@lipi-js/compiler`; this package's API may change in any release.

Node definitions shared by every compiler stage:

- the template AST (`Element`, `BoundText`, `IfBlock`, `ForBlock`, `SwitchBlock`, `LetDeclaration`, attributes and bindings);
- the expression AST;
- `Span`/`SourceFile` for source locations;
- `Diagnostic`;
- the `walkTemplate`/`walkExpression` traversal helpers.

Nodes are plain data (discriminated by `kind`), so they are easy to
snapshot, serialize and transform. Spans are `[start, end)` offsets.
`SourceFile.location()` converts them to 1-based line and column numbers,
building its line index lazily on first use.

This is a workspace-internal package. It will be bundled into `@lipi-js/compiler`
on publish (ADR-012). Allowed dependencies: none.

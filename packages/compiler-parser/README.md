# @lipi-js/compiler-parser

> **Internal package.** Published only because `@lipi-js/compiler` depends on it.
> Use `@lipi-js/compiler`; this package's API may change in any release.

The hand-written template lexer and parser and the expression parser.
[docs/template-grammar.md](../../docs/template-grammar.md) is the syntax
reference.

```ts
import { parseTemplate, parseExpression } from '@lipi-js/compiler-parser';

const { nodes, diagnostics, source } = parseTemplate(html, { url: 'home.component.html' });
const { ast } = parseExpression('user?.name | uppercase', 'binding');
```

- **Never throws on invalid input.** Problems become `LIPI-1xxx`
  diagnostics, and parsing continues to report as many as possible.
- **Exact spans**, including expressions inside entity-encoded attribute
  values.
- **Two expression modes:** `binding` (pipes, no assignments) and `action`
  (event handlers: assignments and `;`, no pipes).

Tests cover valid fixtures, invalid-template fixtures (code, message and
exact span for every diagnostic), expression precedence, and a randomised
robustness test (2,000 generated templates: no throws, all spans
consistent). `pnpm bench` includes parse-time benchmarks.

This is a workspace-internal package. It will be bundled into `@lipi-js/compiler`
on publish (ADR-012). Allowed dependencies: `@lipi-js/compiler-ast`.

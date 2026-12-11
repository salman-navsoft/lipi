# @lipi-js/compiler

The LIPI compiler: turns `@Component` classes and their templates into
direct DOM instructions at build time.

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { lipi } from '@lipi-js/compiler';

export default defineConfig({ plugins: [lipi()] });
```

For each TypeScript file containing decorators, the plugin:

1. reads `@Component` metadata statically (the selector, `template`/`templateUrl`, `styles`/`styleUrl(s)`, `imports`, `encapsulation`), plus the class's `input()`/`output()`/`model()` fields;
2. reads imported components, directives and pipes from the same file, relative imports, or packages that ship `lipi-metadata.json`, to match selectors, resolve pipes and check inputs and outputs. Declaration groups (exported `const` arrays such as `FormsModule`) are expanded, and duplicates are removed;
3. parses, optimizes and analyzes the template, and generates the render function;
4. scopes the CSS (emulated encapsulation);
5. replaces the decorator with `defineComponent(Class, metadata, { render, styles, scopeId })`;
6. lowers any other standard decorators with TypeScript and emits a source map.

Errors fail the build, each shown with a code frame and a hint:

```text
src/todo-app.component.html:18:9 - error LIPI-2003: 'todos' is not an input of TodoItemComponent.

  18 |         [todos]="todo"
     |         ^^^^^^^
  hint: Inputs of TodoItemComponent: todo.
```

## API

| Export                                                 | Purpose                                                                                                                                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lipi(options?)`                                       | Vite plugin. Options: `include(file)`, `preserveWhitespace`.                                                                                                                   |
| `compileFile(code, fileName, host, options?)`          | Compile one module; returns `{ code, map, diagnostics, dependencies }`.                                                                                                        |
| `parseTemplate`, `parseExpression`, `formatDiagnostic` | Parsing and error formatting.                                                                                                                                                  |
| `checkProject({ project, includeCompilerErrors? })`    | Type-check a project's code and templates (what `lipi check` runs); returns `{ diagnostics, files, templates }`. Template type errors are `LIPI-2030` (`TEMPLATE_TYPE_ERROR`). |
| `extractPackageMetadata(sources)`                      | Build a library's `lipi-metadata.json` from its sources (ADR-021).                                                                                                             |
| `readPackageMetadataFile(name, fromFile)`              | Resolve and read a package's `lipi-metadata.json` (used by the plugin).                                                                                                        |

Peer dependencies: `typescript` (~6.0) and, for the plugin, `vite`.

Template syntax and semantics, including every diagnostic code:
[docs/template-grammar.md](../../docs/template-grammar.md).

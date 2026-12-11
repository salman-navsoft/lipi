# @lipi-js/language-service

Editor support for LIPI templates, built on the same type-check blocks as
`lipi check` (ADR-035, [template-grammar §10](../../docs/template-grammar.md#10-type-checking)):

- **Diagnostics** while you type: template type errors (`LIPI-2030`) and
  the compiler's template errors, in `.html` templates and in inline
  templates of `.ts` files, from the editor's unsaved text.
- **Hover**: the type of the expression under the cursor
  (`(property) AppComponent.title: string`, with its doc comment).
- **Go to definition**: from a template expression to the class member,
  and from a `@let`, `@for` item or `#ref` to its declaration in the template.
- **Completion** in template expressions: component members, properties
  after `.` (also while the expression is unfinished), template locals.

Plain TypeScript code is left to the editor's own TypeScript support.

## Use it in an editor

`lipi-language-server` is a [Language Server Protocol](https://microsoft.github.io/language-server-protocol/)
server on stdio. Editors with generic LSP support can start it for `html`
and `typescript` files, for example Neovim:

```lua
vim.lsp.start({
  name = 'lipi',
  cmd = { 'npx', 'lipi-language-server' },
  root_dir = vim.fs.root(0, { 'tsconfig.json' }),
})
```

For VS Code, the repository has an experimental extension in
[`editors/vscode`](../../editors/vscode/README.md) (not published to the
Marketplace).

The server finds the `tsconfig.json` nearest to each opened file and keeps
one project per `tsconfig.json`. Install the package in the project, next
to `@lipi-js/compiler`.

## Use it as a library

```ts
import { LanguageService } from '@lipi-js/language-service';

const service = new LanguageService({ project: '/app/tsconfig.json' });
service.setDocument('/app/src/app/app.component.html', unsavedText);
service.diagnostics('/app/src/app/app.component.html'); // [{ code, message, severity, start, end }]
service.hover(file, offset); // { text, documentation, start, end } | null
service.definition(file, offset); // [{ fileName, start, end }]
service.completions(file, offset); // [{ name, kind }]
```

Offsets are character offsets into the file (the `.html` file, or the
`.ts` file for inline templates).

## Limitations

- LSP subset: full-document sync, diagnostics, hover, definition and
  completion. No rename, references, signature help or code actions yet.
- No completion of element names, attributes, input names or pipe names;
  completion in an empty expression lists component members only.
- Inline templates whose string contains escape sequences are checked,
  but their errors are reported at the decorator, and hover/definition/
  completion don't work in them.
- Every change re-analyzes all components of the project (fine for
  hundreds of components; not yet incremental).
- The type-checking limits of `lipi check` apply (template-grammar §10).

# LIPI for VS Code

Template support for LIPI projects in VS Code, from the project's own
[`@lipi-js/language-service`](../../packages/language-service/README.md):

- template type errors (`LIPI-2030`) and compiler template errors while you
  type, in `.html` templates and inline templates;
- hover, go to definition and completion in template expressions.

The extension starts the `lipi-language-server` installed in the workspace
(`node_modules/@lipi-js/language-service`), so editor checks use the same
compiler version as `lipi check` and `lipi build`. Install it in the project:

```sh
npm install --save-dev @lipi-js/language-service
```

Command: **LIPI: Restart Language Server**.

## Security

The language server is code from the workspace's `node_modules`. The
extension declares that it does not support
[untrusted workspaces](https://code.visualstudio.com/docs/editor/workspace-trust),
so VS Code only starts it after you trust the folder. It also refuses a
server path that points outside the `@lipi-js/language-service` package.

## Status

Experimental, and not published to the Visual Studio Marketplace. It is
tested with unit tests (server lookup); it has not been tested end to end
inside VS Code as part of the repository's checks.

## Run it from the repository

```sh
pnpm install
pnpm build          # also compiles editors/vscode to dist/
```

Open `editors/vscode` in VS Code and press F5 (**Run Extension**, from
`.vscode/launch.json`). In the window that opens, open a LIPI project that
has `@lipi-js/language-service` installed.

Packaging (`.vsix`) and Marketplace publishing are not set up; they need a
publisher account.

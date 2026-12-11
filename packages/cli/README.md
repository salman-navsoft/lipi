# @lipi-js/cli

The `lipi` command-line tool: create projects, run the dev server, build
with size budgets, generate code, test, lint, analyze bundles, and check
versions.

Requires Node ≥ 22.18. Vite is a peer dependency: the CLI uses the
project's own Vite (and its own Vitest and ESLint for `test` and `lint`).

> The `@lipi-js/*` packages are not published to npm yet, so `lipi new`
> generates projects that depend on version `0.0.0`. To try it from a
> checkout of this repository, see [CONTRIBUTING.md](../../CONTRIBUTING.md)
> ("Trying the CLI").

## Commands

| Command                             | Does                                                                                                                                                                                                                                |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lipi new <name>`                   | Creates a project (see below) and installs dependencies                                                                                                                                                                             |
| `lipi serve` (`dev`)                | Vite dev server with the project's config. `--port`, `--host`, `--open`                                                                                                                                                             |
| `lipi build`                        | Type check (as `lipi check`, skipped with `--no-type-check`), then a production build, a size table (raw and gzip, initial vs lazy) and budget checks. `--ssr <entry>` also builds the server entry (`dist/client` + `dist/server`) |
| `lipi check`                        | Type-checks the TypeScript code and the component templates with `tsconfig.json` (`--project`/`-p` for another); exit code 1 on errors                                                                                              |
| `lipi generate <kind> <name>` (`g`) | Generates code (see below)                                                                                                                                                                                                          |
| `lipi test`                         | The project's Vitest (`run`; `--watch`/`-w` to watch). Arguments after `--` pass through                                                                                                                                            |
| `lipi lint`                         | The project's ESLint on `.` (`--fix`; extra paths or arguments pass through)                                                                                                                                                        |
| `lipi analyze`                      | Builds without writing, lists the largest modules per chunk, sizes per package and duplicated packages (`--json`, `--top n`)                                                                                                        |
| `lipi update`                       | Installed vs latest `@lipi-js/*` versions from the npm registry (`--offline` skips it), then registered migrations                                                                                                                  |
| `lipi i18n extract`                 | Collects literal translation keys (`'key' \| translate`, `t('key')`) into a catalog (`--src`, `--out`, `--dry-run`)                                                                                                                 |

Every command has `--help`. Exit codes: 0 on success, 1 on failure, 2 on
wrong usage.

### lipi new

```bash
lipi new my-app                # counter starter
lipi new my-app --router       # with @lipi-js/router: a home page and a lazily loaded page
```

Options: `--directory`, `--prefix` (selector prefix, default `app`),
`--package-manager npm|pnpm|yarn` (default: the one running `lipi`, else
npm), `--skip-install`, `--dry-run`. The target directory must be empty
or missing.

The project includes `vite.config.ts` and `vitest.config.ts` (both with the
`lipi()` compiler plugin), `eslint.config.js`, a strict `tsconfig.json`,
`lipi.config.ts` with a budget, and an app component with a passing spec.
Its scripts are `dev`, `build`, `test`, `lint` and `analyze`, which call
`lipi`.

### lipi generate

| Kind                | Files (in `src/app/[path/]`)                    | Notes                                             |
| ------------------- | ----------------------------------------------- | ------------------------------------------------- |
| `component` (`c`)   | `<name>/<name>.component.{ts,html,css,spec.ts}` | `--flat`: no own folder; `-t`/`--inline-template` |
| `directive` (`d`)   | `<name>.directive.ts` (+ spec)                  | Selector `[<prefix><Name>]`                       |
| `pipe` (`p`)        | `<name>.pipe.ts` (+ spec)                       | Pipe name in camelCase                            |
| `service` (`s`)     | `<name>.service.ts` (+ spec)                    | `providedIn: 'root'`                              |
| `guard` (`g`)       | `<name>.guard.ts` (+ spec)                      | A `CanActivateFn` (@lipi-js/router)               |
| `interceptor` (`i`) | `<name>.interceptor.ts` (+ spec)                | An `HttpInterceptorFn` (@lipi-js/http)            |
| `resolver` (`r`)    | `<name>.resolver.ts` (+ spec)                   | A `ResolveFn` (@lipi-js/router)                   |

`lipi g c admin/user-card` creates `src/app/admin/user-card/…` with
selector `app-user-card` and class `UserCardComponent`. Existing files are
never overwritten without `--force`; `--dry-run` shows what would be
written; `--skip-tests` leaves out the spec. When generated code needs a
package the project doesn't have yet (e.g. `@lipi-js/router` for a guard), a
note says so.

## lipi.config.ts

```ts
import { defineConfig } from '@lipi-js/cli';

export default defineConfig({
  prefix: 'app', // selector prefix for generated code
  sourceRoot: 'src/app', // where generate writes
  budgets: [
    { type: 'initial', maximumWarning: '150kB', maximumError: '300kB' },
    { type: 'bundle', name: 'admin.page', maximumError: '50kB' },
    { type: 'anyScript', maximumWarning: '100kB', compression: 'raw' },
  ],
});
```

`lipi.config.mjs`, `.js` and `.json` work too.

| Budget type              | Measures                                                                            |
| ------------------------ | ----------------------------------------------------------------------------------- |
| `initial`                | What the first page load fetches: entry chunks, their static imports, and their CSS |
| `bundle`                 | The script chunk with that `name` (shown by `lipi build`)                           |
| `anyScript` / `anyStyle` | Each JS / CSS file separately                                                       |
| `all`                    | Every emitted file                                                                  |

Sizes are gzip (level 9) by default, or raw with `compression: 'raw'`.
They are written as `150kB`, `1.5MB`, `2KiB` or bytes. A warning is
printed; an error fails `lipi build` with exit code 1. `--no-budgets`
skips the checks.

## Not included

`--style scss` and other preprocessors (the compiler reads `styleUrl`
files as CSS), workspaces with several projects, `lipi e2e`, and
`lipi deploy`. `lipi update` reports versions but doesn't edit
`package.json`. No migrations exist yet, and it says so.

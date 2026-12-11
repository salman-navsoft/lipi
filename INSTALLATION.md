# Installation

> **The `@lipijs/*` packages are not published to npm yet.** Until they are,
> you use LIPI from a checkout of this repository (below). The commands for
> the published packages are shown for reference and will work once v1.0 is
> released.

## Requirements

| Tool       | Version                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------- |
| Node.js    | 22.18 or newer (TypeScript files run with Node's type stripping)                            |
| TypeScript | 6.0 (`~6.0.3`)                                                                              |
| Vite       | 8 (`^8.4.0`), a peer dependency of `@lipijs/cli` and `@lipijs/compiler`                     |
| Browsers   | Current Chrome, Edge, Firefox and Safari (ES2022). No Internet Explorer or legacy browsers. |

Package managers: npm, pnpm or yarn for apps. Working on LIPI itself needs
pnpm 11 (`corepack enable pnpm`; see [CONTRIBUTING.md](CONTRIBUTING.md)).

## Use LIPI today (from a checkout)

```bash
git clone <repository-url> lipi
cd lipi
pnpm install
pnpm build

# Create an app next to the checkout, linked to its packages:
node packages/cli/dist/bin.js new my-app --router --skip-install \
  --package-manager pnpm --lipi-source "$PWD" --directory ../my-app
pnpm install --dir ../my-app
cd ../my-app
pnpm dev
```

`--lipi-source` makes the new project link `@lipijs/*` from the checkout
instead of the npm registry. After changing LIPI, run `pnpm build` in the
checkout again; the app picks up the new build.

## After the release (npm)

```bash
npx @lipijs/cli new my-app          # add --router for a routed starter
cd my-app
npm run dev
```

`lipi new` installs dependencies with the package manager that runs it
(`--package-manager npm|pnpm|yarn` to choose one, `--skip-install` to skip).

### Adding LIPI to an existing Vite project

```bash
npm install @lipijs/core @lipijs/runtime @lipijs/platform-browser
npm install -D @lipijs/compiler @lipijs/cli typescript vite
```

```ts
// vite.config.ts
import { lipi } from '@lipijs/compiler';
import { defineConfig } from 'vite';

export default defineConfig({ plugins: [lipi()] });
```

```ts
// src/main.ts
import { bootstrapApplication } from '@lipijs/platform-browser';
import { AppComponent } from './app/app.component.js';

bootstrapApplication(AppComponent);
```

The page needs the root component's element, e.g. `<app-root></app-root>`
in `index.html`.

TypeScript settings LIPI relies on (projects from `lipi new` have them):

- **standard decorators:** do not set `experimentalDecorators` (LIPI reports
  `LIPI-C001` if you do);
- `"module": "ESNext"`, `"moduleResolution": "bundler"`, `"target": "ES2022"`.

Add other packages when you need them: `@lipijs/router`, `@lipijs/forms`,
`@lipijs/http`, `@lipijs/common`, `@lipijs/animations`, `@lipijs/i18n`; for tests
`@lipijs/testing`; for server rendering `@lipijs/platform-server`, `@lipijs/ssr`
and `@lipijs/hydration`; during development `@lipijs/devtools`.

## Packages

| Package                                                       | Purpose                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------------ |
| `@lipijs/core`                                                | Components, directives, pipes, signals, dependency injection |
| `@lipijs/runtime`                                             | Code that compiled templates call (install it next to core)  |
| `@lipijs/platform-browser`                                    | `bootstrapApplication()`                                     |
| `@lipijs/compiler`                                            | Template compiler and Vite plugin (build time only)          |
| `@lipijs/cli`                                                 | The `lipi` command (build time only)                         |
| `@lipijs/language-service`                                    | Editor support: the `lipi-language-server` LSP server        |
| `@lipijs/common`                                              | `NgIf`, `NgFor`, `NgClass`… and the built-in pipes           |
| `@lipijs/router`                                              | Routing                                                      |
| `@lipijs/forms`                                               | Template-driven and reactive forms                           |
| `@lipijs/http`                                                | HTTP client and `httpResource()`                             |
| `@lipijs/animations`                                          | Enter and leave animations                                   |
| `@lipijs/i18n`                                                | Translations with ICU plurals and selects                    |
| `@lipijs/testing`                                             | Component and service test utilities                         |
| `@lipijs/platform-server`, `@lipijs/ssr`, `@lipijs/hydration` | Server rendering and hydration                               |
| `@lipijs/devtools`                                            | In-page component inspector for development                  |

Every export is listed in [API_REFERENCE.md](API_REFERENCE.md).

## Troubleshooting

| Problem                                                       | Fix                                                                                             |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `LIPI-R102: '…' has no compiled template`                     | Add `lipi()` from `@lipijs/compiler` to `plugins` in `vite.config.ts` (and `vitest.config.ts`). |
| `LIPI-C001: @Component must be applied … standard decorators` | Remove `experimentalDecorators` from `tsconfig.json`.                                           |
| `LIPI-2001: 'x' is not a known element`                       | Add the component to the `imports` of the component that uses it.                               |
| `LIPI-2007` on `[(ngModel)]`                                  | Add `FormsModule` from `@lipijs/forms` to the component's `imports`.                            |

All error codes are explained in [docs/errors.md](docs/errors.md).

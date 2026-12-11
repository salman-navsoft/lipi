/**
 * Files of a new LIPI application (`lipi new`).
 */
import { VERSION } from '../version.js';

export interface AppTemplateOptions {
  readonly name: string;
  readonly prefix: string;
  readonly router: boolean;
  /** Dependency specifier for @lipi-js/* packages, by package dir name (default: `VERSION`). */
  readonly lipiSpecifier: (pkg: string) => string;
  /** The package manager the README's commands are written for (default npm). */
  readonly packageManager?: 'npm' | 'pnpm' | 'yarn';
}

/** The project README, with commands for the chosen package manager. */
function readme(name: string, pm: 'npm' | 'pnpm' | 'yarn'): string {
  const script = (s: string): string =>
    pm === 'npm' ? (s === 'test' ? 'npm test' : `npm run ${s}`) : `${pm} ${s}`;
  const rows: [string, string][] = [
    [script('dev'), 'Development server with reload'],
    [script('build'), 'Type check, then production build into `dist/`, checking budgets'],
    [script('check'), 'Type-check the code and the templates'],
    [script('test'), 'Unit tests (Vitest, jsdom)'],
    [script('lint'), 'ESLint'],
    [script('analyze'), 'Size breakdown of the production build'],
  ];
  const table: string[][] = [['Command', 'Does'], ...rows.map(([c, d]) => [`\`${c}\``, d])];
  const width = [0, 1].map((i) => Math.max(...table.map((r) => (r[i] ?? '').length)));
  const line = (cells: string[]): string =>
    `| ${cells.map((c, i) => c.padEnd(width[i] ?? 0)).join(' | ')} |`;
  const runner = pm === 'npm' ? 'npx' : pm === 'pnpm' ? 'pnpm exec' : 'yarn';
  return [
    `# ${name}`,
    '',
    'A LIPI application.',
    '',
    line(table[0] ?? []),
    line(width.map((w) => '-'.repeat(w))),
    ...table.slice(1).map(line),
    '',
    `Generate code with \`${runner} lipi generate component|directive|pipe|service|guard|interceptor|resolver <name>\`.`,
    '',
  ].join('\n');
}

/** Versions of third-party tools in generated projects (kept in sync with this repo). */
export const TOOL_VERSIONS = {
  vite: '^8.4.0',
  vitest: '^5.1.2',
  jsdom: '^31.0.1',
  typescript: '~6.0.3',
  eslint: '^10.16.0',
  'typescript-eslint': '^8.74.0',
  '@eslint/js': '^10.0.1',
} as const;

const json = (value: unknown): string => JSON.stringify(value, null, 2) + '\n';

export function defaultSpecifier(): string {
  return VERSION;
}

/** Relative path → content. */
export function appFiles(o: AppTemplateOptions): Record<string, string> {
  const lipi = (pkg: string): [string, string] => [`@lipi-js/${pkg}`, o.lipiSpecifier(pkg)];
  const runtimePackages = ['core', 'runtime', 'platform-browser', ...(o.router ? ['router'] : [])];
  const files: Record<string, string> = {
    'package.json': json({
      name: o.name,
      version: '0.0.0',
      private: true,
      type: 'module',
      scripts: {
        dev: 'lipi serve',
        build: 'lipi build',
        check: 'lipi check',
        test: 'lipi test',
        lint: 'lipi lint',
        analyze: 'lipi analyze',
      },
      dependencies: Object.fromEntries(runtimePackages.map(lipi)),
      devDependencies: Object.fromEntries(
        [...[lipi('cli'), lipi('compiler')], ...Object.entries(TOOL_VERSIONS)].sort(([a], [b]) =>
          a.localeCompare(b),
        ),
      ),
      engines: { node: '>=22.18.0' },
    }),
    'tsconfig.json': json({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        lib: ['ES2022', 'DOM', 'DOM.Iterable'],
        types: ['vite/client', 'vitest/globals'],
        strict: true,
        noUncheckedIndexedAccess: true,
        noImplicitOverride: true,
        verbatimModuleSyntax: true,
        skipLibCheck: true,
        noEmit: true,
      },
      include: ['src', '*.config.ts'],
    }),
    'vite.config.ts': `import { lipi } from '@lipi-js/compiler';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [lipi()],
});
`,
    'vitest.config.ts': `import { lipi } from '@lipi-js/compiler';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [lipi()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
  },
});
`,
    'eslint.config.js': `import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
`,
    'lipi.config.ts': `import { defineConfig } from '@lipi-js/cli';

export default defineConfig({
  prefix: '${o.prefix}',
  // \`lipi build\` fails when the first page load gets larger than this (gzip).
  budgets: [{ type: 'initial', maximumWarning: '150kB', maximumError: '300kB' }],
});
`,
    '.gitignore': 'node_modules\ndist\n*.log\n',
    'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${o.name}</title>
    <link rel="stylesheet" href="/src/styles.css" />
  </head>
  <body>
    <${o.prefix}-root>Loading…</${o.prefix}-root>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
`,
    'src/styles.css': `body {
  font-family: system-ui, sans-serif;
  margin: 2rem;
}
`,
    'src/main.ts': o.router
      ? `import { bootstrapApplication } from '@lipi-js/platform-browser';
import { provideRouter } from '@lipi-js/router';
import { AppComponent } from './app/app.component.js';
import { routes } from './app/app.routes.js';

bootstrapApplication(AppComponent, { providers: [provideRouter(routes)] });
`
      : `import { bootstrapApplication } from '@lipi-js/platform-browser';
import { AppComponent } from './app/app.component.js';

bootstrapApplication(AppComponent);
`,
    'src/app/app.component.ts': o.router
      ? `import { Component } from '@lipi-js/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@lipi-js/router';

@Component({
  selector: '${o.prefix}-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  readonly title = '${o.name}';
}
`
      : `import { Component, signal } from '@lipi-js/core';

@Component({
  selector: '${o.prefix}-root',
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  readonly title = '${o.name}';
  readonly count = signal(0);

  increment(): void {
    this.count.update((n) => n + 1);
  }
}
`,
    'src/app/app.component.html': o.router
      ? `<h1>{{ title }}</h1>
<nav>
  <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">Home</a>
  <a routerLink="/about" routerLinkActive="active">About</a>
</nav>
<router-outlet />
`
      : `<h1>{{ title }}</h1>
<button type="button" (click)="increment()">Clicked {{ count() }} times</button>
`,
    'src/app/app.component.css': `h1 {
  color: #3a3aa8;
}
${o.router ? 'a.active {\n  font-weight: bold;\n}\n' : ''}`,
    'src/app/app.component.spec.ts': o.router
      ? `import { afterEach, expect, it, vi } from 'vitest';
import { bootstrapApplication, type ApplicationRef } from '@lipi-js/platform-browser';
import { MemoryHistory, provideRouter } from '@lipi-js/router';
import { AppComponent } from './app.component.js';
import { routes } from './app.routes.js';

let app: ApplicationRef<AppComponent> | undefined;
afterEach(() => app?.destroy());

it('renders the home page, then the lazy about page', async () => {
  document.body.innerHTML = '<${o.prefix}-root></${o.prefix}-root>';
  const history = new MemoryHistory('/');
  app = bootstrapApplication(AppComponent, { providers: [provideRouter(routes, { history })] });
  await vi.waitFor(() => expect(document.querySelector('h2')?.textContent).toBe('Home'));
  (document.querySelector('a[href="/about"]') as HTMLAnchorElement).click();
  await vi.waitFor(() => expect(document.querySelector('h2')?.textContent).toBe('About'));
});
`
      : `import { afterEach, expect, it } from 'vitest';
import { bootstrapApplication, type ApplicationRef } from '@lipi-js/platform-browser';
import { AppComponent } from './app.component.js';

let app: ApplicationRef<AppComponent> | undefined;
afterEach(() => app?.destroy());

it('renders the title and counts clicks', () => {
  document.body.innerHTML = '<${o.prefix}-root></${o.prefix}-root>';
  app = bootstrapApplication(AppComponent);
  expect(document.querySelector('h1')?.textContent).toBe('${o.name}');
  const button = document.querySelector('button') as HTMLButtonElement;
  button.click();
  expect(button.textContent).toBe('Clicked 1 times');
});
`,
    'README.md': readme(o.name, o.packageManager ?? 'npm'),
  };
  if (o.router) {
    files['src/app/app.routes.ts'] = `import type { Routes } from '@lipi-js/router';
import { HomePage } from './home/home.page.js';

export const routes: Routes = [
  { path: '', component: HomePage, pathMatch: 'full' },
  // Loaded on first visit, as a separate chunk.
  { path: 'about', loadComponent: () => import('./about/about.page.js') },
  { path: '**', redirectTo: '' },
];
`;
    files['src/app/home/home.page.ts'] = `import { Component } from '@lipi-js/core';

@Component({ selector: '${o.prefix}-home', template: '<h2>Home</h2><p>Welcome.</p>' })
export class HomePage {}
`;
    files['src/app/about/about.page.ts'] = `import { Component } from '@lipi-js/core';

@Component({ selector: '${o.prefix}-about', template: '<h2>About</h2><p>Built with LIPI.</p>' })
export default class AboutPage {}
`;
  }
  return files;
}

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { run, VERSION } from './cli.js';
import type { CliContext } from './context.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lipi-cli-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function lipi(argv: string[], context: Partial<Omit<CliContext, 'io'>> = {}) {
  let out = '';
  let err = '';
  const code = await run(
    argv,
    { out: (t) => (out += t), err: (t) => (err += t) },
    { cwd: dir, env: {}, ...context },
  );
  return { code, out, err };
}

/** All files under `root`, relative and sorted. */
function tree(root: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else out.push(relative(root, p));
    }
  };
  walk(root);
  return out.sort();
}

describe('lipi', () => {
  it('prints usage, version and per-command help', async () => {
    const help = await lipi([]);
    expect(help.code).toBe(0);
    for (const c of [
      'new',
      'serve',
      'build',
      'check',
      'generate',
      'test',
      'lint',
      'analyze',
      'update',
    ])
      expect(help.out).toContain(`  ${c}`);
    expect((await lipi(['--version'])).out).toBe(`${VERSION}\n`);
    const gen = await lipi(['g', '--help']);
    expect(gen.out).toContain(
      'Usage: lipi generate <component|directive|pipe|service|guard|interceptor|resolver>',
    );
    expect(gen.out).toContain('--inline-template');
  });

  it('fails with exit code 1 on unknown commands and 2 on usage errors', async () => {
    const unknown = await lipi(['frobnicate']);
    expect(unknown.code).toBe(1);
    expect(unknown.err).toContain("unknown command 'frobnicate'");
    const bad = await lipi(['new', 'x', '--nope']);
    expect(bad.code).toBe(2);
    expect(bad.err).toContain("Unknown option '--nope'");
    expect(bad.err).toContain("Run 'lipi new --help'");
  });
});

describe('lipi new', () => {
  it('creates a project and installs with the detected package manager', async () => {
    const calls: string[] = [];
    const r = await lipi(['new', 'my-app'], {
      env: { npm_config_user_agent: 'pnpm/11.0.0 node/v22' },
      exec: (cmd, args, cwd) => {
        calls.push(`${cmd} ${args.join(' ')} @ ${relative(dir, cwd)}`);
        return Promise.resolve(0);
      },
    });
    expect(r.code).toBe(0);
    expect(calls).toEqual(['pnpm install @ my-app']);
    const readme = readFileSync(join(dir, 'my-app/README.md'), 'utf8');
    expect(readme).toContain('| `pnpm dev`     | Development server with reload ');
    expect(readme).toContain('`pnpm exec lipi generate');
    expect(readme).not.toContain('npm run');
    expect(tree(join(dir, 'my-app'))).toEqual([
      '.gitignore',
      'README.md',
      'eslint.config.js',
      'index.html',
      'lipi.config.ts',
      'package.json',
      'src/app/app.component.css',
      'src/app/app.component.html',
      'src/app/app.component.spec.ts',
      'src/app/app.component.ts',
      'src/main.ts',
      'src/styles.css',
      'tsconfig.json',
      'vite.config.ts',
      'vitest.config.ts',
    ]);
    const pkg = JSON.parse(readFileSync(join(dir, 'my-app/package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.dependencies).toEqual({
      '@lipi-js/core': VERSION,
      '@lipi-js/runtime': VERSION,
      '@lipi-js/platform-browser': VERSION,
    });
    expect(pkg.devDependencies['@lipi-js/cli']).toBe(VERSION);
    expect(readFileSync(join(dir, 'my-app/index.html'), 'utf8')).toContain('<app-root>');
    expect(r.out).toContain('cd my-app');
  });

  it('adds the router, a custom prefix and linked sources', async () => {
    const r = await lipi([
      'new',
      'shop',
      '--router',
      '--prefix',
      'shop',
      '--skip-install',
      '--package-manager',
      'npm',
      '--lipi-source',
      '/repo',
    ]);
    expect(r.code).toBe(0);
    const files = tree(join(dir, 'shop'));
    expect(files).toContain('src/app/app.routes.ts');
    expect(files).toContain('src/app/about/about.page.ts');
    const pkg = readFileSync(join(dir, 'shop/package.json'), 'utf8');
    expect(pkg).toContain('"@lipi-js/router": "file:/repo/packages/router"');
    expect(readFileSync(join(dir, 'shop/src/app/app.component.ts'), 'utf8')).toContain(
      "selector: 'shop-root'",
    );
    expect(r.out).toContain('npm install');
  });

  it('supports dry runs and refuses bad names or non-empty directories', async () => {
    const dry = await lipi(['new', 'x', '--dry-run']);
    expect(dry.out).toContain('CREATE x/package.json');
    expect(dry.out).toContain('Dry run: nothing was written.');
    expect(existsSync(join(dir, 'x'))).toBe(false);
    expect((await lipi(['new'])).err).toContain('Give the project a name');
    expect((await lipi(['new', 'My App'])).err).toContain('not a valid project name');
    expect((await lipi(['new', 'x', '--prefix', 'X'])).code).toBe(2);
    mkdirSync(join(dir, 'taken'));
    writeFileSync(join(dir, 'taken/file'), '');
    expect((await lipi(['new', 'taken', '--skip-install'])).err).toContain(
      'already exists and is not empty',
    );
  });

  it('reports a failed install but keeps the files', async () => {
    const r = await lipi(['new', 'app', '--package-manager', 'npm'], {
      exec: () => Promise.resolve(7),
    });
    expect(r.code).toBe(7);
    expect(r.err).toContain('npm install failed (exit code 7)');
    expect(existsSync(join(dir, 'app/package.json'))).toBe(true);
  });
});

describe('lipi generate', () => {
  beforeEach(() => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'p', dependencies: { '@lipi-js/core': '0' } }),
    );
    writeFileSync(join(dir, 'lipi.config.json'), JSON.stringify({ prefix: 'acme' }));
  });

  it('generates each schematic with conventional names, inside nested folders', async () => {
    const cases: [string[], string[]][] = [
      [
        ['g', 'c', 'admin/user-card'],
        [
          'src/app/admin/user-card/user-card.component.css',
          'src/app/admin/user-card/user-card.component.html',
          'src/app/admin/user-card/user-card.component.spec.ts',
          'src/app/admin/user-card/user-card.component.ts',
        ],
      ],
      [
        ['generate', 'directive', 'highlight'],
        ['src/app/highlight.directive.spec.ts', 'src/app/highlight.directive.ts'],
      ],
      [['g', 'pipe', 'shout-case', '--skip-tests'], ['src/app/shout-case.pipe.ts']],
      [
        ['g', 's', 'auth'],
        ['src/app/auth.service.spec.ts', 'src/app/auth.service.ts'],
      ],
      [
        ['g', 'guard', 'signed-in'],
        ['src/app/signed-in.guard.spec.ts', 'src/app/signed-in.guard.ts'],
      ],
      [
        ['g', 'interceptor', 'auth-header'],
        ['src/app/auth-header.interceptor.spec.ts', 'src/app/auth-header.interceptor.ts'],
      ],
      [
        ['g', 'resolver', 'user'],
        ['src/app/user.resolver.spec.ts', 'src/app/user.resolver.ts'],
      ],
    ];
    for (const [argv, expected] of cases) {
      const before = new Set(existsSync(join(dir, 'src')) ? tree(dir) : []);
      const r = await lipi(argv);
      expect(r.code, r.err).toBe(0);
      expect(tree(dir).filter((f) => !before.has(f) && f.startsWith('src/'))).toEqual(expected);
    }
    const component = readFileSync(
      join(dir, 'src/app/admin/user-card/user-card.component.ts'),
      'utf8',
    );
    expect(component).toContain("selector: 'acme-user-card'");
    expect(component).toContain('export class UserCardComponent');
    expect(readFileSync(join(dir, 'src/app/highlight.directive.ts'), 'utf8')).toContain(
      "selector: '[acmeHighlight]'",
    );
    expect(readFileSync(join(dir, 'src/app/shout-case.pipe.ts'), 'utf8')).toContain(
      "name: 'shoutCase'",
    );
    expect(readFileSync(join(dir, 'src/app/signed-in.guard.ts'), 'utf8')).toContain(
      'export const signedInGuard: CanActivateFn',
    );
  });

  it('notes missing packages, supports --flat and inline templates, and never overwrites silently', async () => {
    const guard = await lipi(['g', 'guard', 'admin']);
    expect(guard.err).toContain('uses @lipi-js/router, which is not in package.json yet');
    await lipi(['g', 'c', 'badge', '--flat', '-t']);
    expect(tree(dir).filter((f) => f.includes('badge'))).toEqual([
      'src/app/badge.component.spec.ts',
      'src/app/badge.component.ts',
    ]);
    expect(readFileSync(join(dir, 'src/app/badge.component.ts'), 'utf8')).toContain('template: `');
    const again = await lipi(['g', 'c', 'badge', '--flat', '-t']);
    expect(again.code).toBe(1);
    expect(again.err).toContain('already exist (use --force to overwrite)');
    expect((await lipi(['g', 'c', 'badge', '--flat', '-t', '--force'])).out).toContain(
      'UPDATE src/app/badge.component.ts',
    );
    expect((await lipi(['g', 'widget', 'x'])).err).toContain("Unknown schematic 'widget'");
    expect((await lipi(['g', 'c', '9lives'])).err).toContain('not a valid component name');
    const dry = await lipi(['g', 's', 'cart', '--dry-run']);
    expect(dry.out).toContain('CREATE src/app/cart.service.ts');
    expect(existsSync(join(dir, 'src/app/cart.service.ts'))).toBe(false);
  });

  it('works from a subdirectory and respects sourceRoot', async () => {
    writeFileSync(join(dir, 'lipi.config.json'), JSON.stringify({ sourceRoot: 'lib' }));
    mkdirSync(join(dir, 'deep/er'), { recursive: true });
    const r = await lipi(['g', 's', 'store'], { cwd: join(dir, 'deep/er') });
    expect(r.code).toBe(0);
    expect(existsSync(join(dir, 'lib/store.service.ts'))).toBe(true);
  });
});

describe('lipi test / lint', () => {
  it("runs the project's own tools with extra arguments", async () => {
    writeFileSync(join(dir, 'package.json'), '{}');
    for (const [pkg, bin] of [
      ['vitest', 'vitest.mjs'],
      ['eslint', 'bin/eslint.js'],
    ] as const) {
      mkdirSync(join(dir, 'node_modules', pkg, ...bin.split('/').slice(0, -1)), {
        recursive: true,
      });
      writeFileSync(
        join(dir, 'node_modules', pkg, 'package.json'),
        JSON.stringify({ name: pkg, bin: { [pkg]: bin } }),
      );
    }
    const calls: string[][] = [];
    const exec = (_cmd: string, args: readonly string[]) => {
      calls.push(args.map((a) => a.replace(dir, '<root>')));
      return Promise.resolve(3);
    };
    expect((await lipi(['test', '--', '--reporter=dot'], { exec })).code).toBe(3);
    await lipi(['test', '-w'], { exec });
    await lipi(['lint', '--fix', 'src'], { exec });
    expect(calls).toEqual([
      ['<root>/node_modules/vitest/vitest.mjs', 'run', '--reporter=dot'],
      ['<root>/node_modules/vitest/vitest.mjs', 'watch'],
      ['<root>/node_modules/eslint/bin/eslint.js', '.', '--fix', 'src'],
    ]);
    rmSync(join(dir, 'node_modules/eslint'), { recursive: true });
    expect((await lipi(['lint'], { exec })).err).toContain(
      "'eslint' is not installed in this project",
    );
  });
});

describe('lipi update', () => {
  beforeEach(() => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        dependencies: { '@lipi-js/core': '0.0.0', other: '1' },
        devDependencies: { '@lipi-js/cli': '0.0.0' },
      }),
    );
  });

  it('shows installed and latest versions without changing package.json', async () => {
    const asked: string[] = [];
    const r = await lipi(['update'], {
      fetch: (url) => {
        asked.push(url);
        return Promise.resolve(
          url.includes('core')
            ? {
                ok: true,
                status: 200,
                json: () => Promise.resolve({ 'dist-tags': { latest: '1.2.3' } }),
              }
            : { ok: false, status: 404, json: () => Promise.resolve({}) },
        );
      },
    });
    expect(r.code).toBe(0);
    expect(asked).toEqual([
      'https://registry.npmjs.org/@lipi-js%2fcore',
      'https://registry.npmjs.org/@lipi-js%2fcli',
    ]);
    expect(r.out).toMatch(/@lipi-js\/core\s+0\.0\.0\s+1\.2\.3/);
    expect(r.out).toMatch(/@lipi-js\/cli\s+0\.0\.0\s+not published/);
    expect(r.out).toContain('No migrations are registered yet');
  });

  it('can stay offline and survives an unreachable registry', async () => {
    const offline = await lipi(['update', '--offline'], {
      fetch: () => Promise.reject(new Error('should not be called')),
    });
    expect(offline.out).toMatch(/@lipi-js\/core\s+0\.0\.0\s+-/);
    const down = await lipi(['update'], { fetch: () => Promise.reject(new Error('ENOTFOUND')) });
    expect(down.out).toContain('registry unreachable');
  });
});

describe('lipi i18n extract', () => {
  beforeEach(() => {
    writeFileSync(join(dir, 'package.json'), '{}');
    mkdirSync(join(dir, 'src/app'), { recursive: true });
    writeFileSync(
      join(dir, 'src/app/a.html'),
      `<h1>{{ 'home.title' | translate }}</h1><p>{{ "cart.items" | translate: { n: 1 } }}</p>`,
    );
    writeFileSync(
      join(dir, 'src/app/b.ts'),
      `const x = this.i18n.t('errors.network'); const y = t("home.title"); const z = format('not.a.key'); const w = this.i18n.t(dynamic);`,
    );
    writeFileSync(join(dir, 'src/app/b.spec.ts'), `t('only.in.tests')`);
  });

  it('adds new keys to the catalog and reports unused ones', async () => {
    mkdirSync(join(dir, 'src/i18n'));
    writeFileSync(
      join(dir, 'src/i18n/en.json'),
      JSON.stringify({ home: { title: 'Home' }, old: 'Old' }),
    );
    const r = await lipi(['i18n', 'extract']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('Found 3 key(s) in src; 2 new, 1 unused.');
    expect(r.out).toContain('  + cart.items  (src/app/a.html)');
    expect(r.out).toContain('  ? old  (not found in the sources; kept)');
    expect(JSON.parse(readFileSync(join(dir, 'src/i18n/en.json'), 'utf8'))).toEqual({
      'cart.items': 'cart.items',
      'errors.network': 'errors.network',
      'home.title': 'Home',
      old: 'Old',
    });
  });

  it('creates the catalog, supports --out and --dry-run, and checks usage', async () => {
    const dry = await lipi(['i18n', 'extract', '--out', 'locales/hi.json', '--dry-run']);
    expect(dry.out).toContain('CREATE locales/hi.json');
    expect(existsSync(join(dir, 'locales/hi.json'))).toBe(false);
    await lipi(['i18n', 'extract']);
    expect(
      Object.keys(JSON.parse(readFileSync(join(dir, 'src/i18n/en.json'), 'utf8')) as object),
    ).toEqual(['cart.items', 'errors.network', 'home.title']);
    expect((await lipi(['i18n'])).code).toBe(2);
  });
});

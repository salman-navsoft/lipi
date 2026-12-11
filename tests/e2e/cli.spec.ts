/**
 * End to end: `lipi new` → install (linking this repository's packages) →
 * build, budgets, test, lint, generate, analyze and serve in that project.
 * Needs the packages built (`pnpm test` builds first) and pnpm's store
 * (installs use --prefer-offline).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../../tools/scripts/workspace.ts';

const BIN = join(REPO_ROOT, 'packages/cli/dist/bin.js');
/** The test runner's module conditions must not leak into the child processes. */
const env = { ...process.env, NODE_OPTIONS: '' };

let dir: string;
let app: string;
let log = '';

interface Result {
  code: number;
  out: string;
  err: string;
}

/** Runs a program, capturing its output (also appended to `log` for failure messages). */
function exec(
  command: string,
  args: readonly string[],
  cwd: string,
  signal?: AbortSignal,
): Promise<Result> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { cwd, env });
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    signal?.addEventListener('abort', () => child.kill('SIGINT'), { once: true });
    child.on('error', reject);
    child.on('close', (code) => {
      log += `\n$ ${command} ${args.join(' ')}\n${out}${err}`;
      resolve({ code: code ?? 1, out, err });
    });
  });
}

/** The built `lipi` binary, as a user would run it. */
const lipi = (argv: string[], options: { cwd?: string; signal?: AbortSignal } = {}) =>
  exec(process.execPath, [BIN, ...argv], options.cwd ?? app, options.signal);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'lipi-e2e-'));
  app = join(dir, 'demo');
  const created = await lipi(
    [
      'new',
      'demo',
      '--router',
      '--skip-install',
      '--package-manager',
      'pnpm',
      '--lipi-source',
      REPO_ROOT,
    ],
    { cwd: dir },
  );
  expect(created.code, log).toBe(0);
  // This repository's pnpm (and its store), so the install works offline.
  const install = await exec('pnpm', ['install', '--prefer-offline', '--dir', app], REPO_ROOT);
  expect(install.code, log).toBe(0);
}, 180_000);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('a project created by lipi new', () => {
  it('builds within its budgets, with the lazy page in its own chunk', async () => {
    const r = await lipi(['build']);
    expect(r.code, log).toBe(0);
    expect(r.out).toMatch(/assets\/index-[\w-]+\.js\s+initial/);
    expect(r.out).toMatch(/assets\/about\.page-[\w-]+\.js\s+lazy/);
    expect(r.out).toContain('Budgets: 1 of 1 within limits.');
    expect(readdirSync(join(app, 'dist/assets')).some((f) => f.startsWith('about.page-'))).toBe(
      true,
    );
  }, 120_000);

  it('fails the build when a budget is exceeded', async () => {
    const config = join(app, 'lipi.config.json');
    writeFileSync(config, JSON.stringify({ budgets: [{ type: 'initial', maximumError: '1kB' }] }));
    // lipi.config.ts takes precedence: move it away for this check.
    const ts = join(app, 'lipi.config.ts');
    renameSync(ts, `${ts}.off`);
    try {
      const r = await lipi(['build']);
      expect(r.code).toBe(1);
      expect(r.err).toMatch(
        /Budget error: initial is [\d.]+ kB gzip, over the error budget of 1\.00 kB/,
      );
    } finally {
      renameSync(`${ts}.off`, ts);
      rmSync(config);
    }
  }, 120_000);

  it('passes its own tests, lint and type check, also after generating code', async () => {
    for (const kind of ['component', 'directive', 'pipe', 'service', 'guard', 'resolver']) {
      expect((await lipi(['generate', kind, `sample-${kind}`])).code, log).toBe(0);
    }
    const test = await lipi(['test']);
    expect(test.code, log).toBe(0);
    expect(test.out).toMatch(/Test Files\s+7 passed \(7\)/);
    expect((await lipi(['lint'])).code, log).toBe(0);
    const check = await lipi(['check']);
    expect(check.code, log).toBe(0);
    expect(check.out).toMatch(/Type-checked \d+ files and \d+ templates: 0 errors\./);
    const tsc = await exec(
      process.execPath,
      [join(app, 'node_modules/typescript/bin/tsc'), '--noEmit', '-p', app],
      app,
    );
    expect(tsc.code, log).toBe(0);
  }, 180_000);

  it('stops the build on a template type error', async () => {
    const file = join(app, 'src/app/broken.component.ts');
    writeFileSync(
      file,
      `import { Component, signal } from '@lipi-js/core';

@Component({ selector: 'app-broken', template: '<p>{{ count().toUpperCase() }}</p>' })
export class BrokenComponent {
  readonly count = signal(1);
}
`,
    );
    try {
      const check = await lipi(['check']);
      expect(check.code, log).toBe(1);
      expect(check.err).toContain(
        "error LIPI-2030: Property 'toUpperCase' does not exist on type 'number'. (TS2339)",
      );
      expect(check.out).toContain('1 error.');
      const build = await lipi(['build']);
      expect(build.code).toBe(1);
      expect(build.err).toContain('Build stopped: fix the type errors above');
      expect((await lipi(['build', '--no-type-check'])).code, log).toBe(0);
    } finally {
      rmSync(file);
    }
  }, 180_000);

  it('analyzes the build', async () => {
    const r = await lipi(['analyze', '--json']);
    expect(r.code, log).toBe(0);
    const analysis = JSON.parse(r.out) as {
      packages: { name: string; bytes: number }[];
      duplicates: unknown[];
    };
    expect(analysis.packages.map((p) => p.name)).toEqual(
      expect.arrayContaining(['@lipi-js/router', '@lipi-js/core', '(app)']),
    );
    expect(analysis.duplicates).toEqual([]);
  }, 120_000);

  it('serves the app in development', async () => {
    const stop = new AbortController();
    const port = 5600 + Math.floor(Math.random() * 300);
    const serving = lipi(['serve', '--port', String(port)], { signal: stop.signal });
    try {
      let html = '';
      for (let i = 0; i < 100 && html === ''; i++) {
        await new Promise((r) => setTimeout(r, 100));
        html = await fetch(`http://localhost:${String(port)}/about`).then(
          (res) => res.text(),
          () => '',
        );
      }
      expect(html).toContain('<app-root>');
      const main = await fetch(`http://localhost:${String(port)}/src/main.ts`).then((res) =>
        res.text(),
      );
      expect(main).toContain('bootstrapApplication');
    } finally {
      stop.abort();
      expect((await serving).code).toBe(0);
    }
    expect(existsSync(join(app, 'node_modules'))).toBe(true);
  }, 60_000);
});

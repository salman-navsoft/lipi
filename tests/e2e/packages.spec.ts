/**
 * End to end for the release artifacts: packs every package exactly as
 * `pnpm release:pack` does, checks the tarball contents, then installs the
 * tarballs (and nothing from this repository) into a project created by
 * `lipi new`, and builds, tests and type-checks it with the installed CLI.
 * Needs the packages built (`pnpm test` builds first) and pnpm's store
 * (installs use --prefer-offline).
 */
import { execFileSync, spawn } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { packAll, type PackResult } from '../../tools/scripts/release.ts';
import { REPO_ROOT } from '../../tools/scripts/workspace.ts';

/** The test runner's module conditions must not leak into the child processes. */
const env = { ...process.env, NODE_OPTIONS: '' };

let dir: string;
let app: string;
let tarballs: PackResult[];
let log = '';

function exec(command: string, args: readonly string[], cwd: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { cwd, env });
    let output = '';
    child.stdout.on('data', (d: Buffer) => (output += d.toString()));
    child.stderr.on('data', (d: Buffer) => (output += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      log += `\n$ ${command} ${args.join(' ')}\n${output}`;
      resolve(code ?? 1);
    });
  });
}

function listTarball(file: string): string[] {
  return execFileSync('tar', ['-tzf', file], { encoding: 'utf8' }).trim().split('\n');
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'lipi-packages-'));
  tarballs = packAll(join(dir, 'tarballs'));
  app = join(dir, 'demo');
  const created = await exec(
    process.execPath,
    [
      join(REPO_ROOT, 'packages/cli/dist/bin.js'),
      'new',
      'demo',
      '--router',
      '--skip-install',
      '--package-manager',
      'pnpm',
    ],
    dir,
  );
  expect(created, log).toBe(0);

  // Every @lipi-js/* package, direct or transitive, comes from its tarball.
  const fromTarball = Object.fromEntries(tarballs.map((t) => [t.name, `file:${t.tarball}`]));
  const manifestFile = join(app, 'package.json');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Record<
    string,
    Record<string, string>
  >;
  for (const field of ['dependencies', 'devDependencies']) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      const tarball = fromTarball[name];
      if (tarball !== undefined) (manifest[field] ?? {})[name] = tarball;
    }
  }
  // Also depend on the packages the template doesn't use, so the probe below
  // can import them. pnpm's strict layout still resolves each package's own
  // imports only through its declared dependencies.
  for (const t of tarballs) {
    const declared = manifest['dependencies']?.[t.name] ?? manifest['devDependencies']?.[t.name];
    if (declared === undefined) (manifest['dependencies'] ??= {})[t.name] = `file:${t.tarball}`;
  }
  writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
  writeFileSync(
    join(app, 'pnpm-workspace.yaml'),
    `overrides:\n${tarballs.map((t) => `  '${t.name}': '${fromTarball[t.name] ?? ''}'`).join('\n')}\n`,
  );
  // This repository's pnpm (and its store), so the install works offline.
  const install = await exec('pnpm', ['install', '--prefer-offline', '--dir', app], REPO_ROOT);
  expect(install, log).toBe(0);
}, 300_000);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('the release tarballs', () => {
  it('contain the built files, README, LICENSE and manifest, and nothing else', () => {
    expect(tarballs).toHaveLength(24);
    for (const { name, tarball } of tarballs) {
      const files = listTarball(tarball);
      expect(files, name).toEqual(
        expect.arrayContaining([
          'package/LICENSE',
          'package/README.md',
          'package/package.json',
          'package/dist/index.js',
          'package/dist/index.d.ts',
        ]),
      );
      const unexpected = files.filter(
        (f) =>
          !/^package\/(LICENSE|README\.md|package\.json|lipi-metadata\.json)$/.test(f) &&
          !/^package\/dist\/.+\.(js|d\.ts)$/.test(f),
      );
      expect(unexpected, name).toEqual([]);
    }
  });

  it('install into a new project that builds, tests and type-checks', async () => {
    for (const { name } of tarballs) {
      const installed = realpathSync(join(app, 'node_modules', name));
      expect(installed.startsWith(REPO_ROOT), name).toBe(false);
      expect(existsSync(join(installed, 'src')), name).toBe(false);
    }
    const lipi = join(app, 'node_modules/@lipi-js/cli/dist/bin.js');
    expect(await exec(process.execPath, [lipi, 'build'], app), log).toBe(0);
    expect(log).toContain('Budgets: 1 of 1 within limits.');
    expect(await exec(process.execPath, [lipi, 'test'], app), log).toBe(0);
    expect(
      await exec(
        process.execPath,
        [join(app, 'node_modules/typescript/bin/tsc'), '--noEmit', '-p', app],
        app,
      ),
      log,
    ).toBe(0);
  }, 240_000);

  it('resolve every export of every package from the installed project', async () => {
    const probe = join(app, 'probe.mjs');
    writeFileSync(
      probe,
      tarballs
        .map((t) => {
          const manifest = JSON.parse(
            execFileSync('tar', ['-xzOf', t.tarball, 'package/package.json'], {
              encoding: 'utf8',
            }),
          ) as { exports: Record<string, unknown> };
          return Object.keys(manifest.exports)
            .filter((key) => key !== './package.json')
            .map((key) => `await import(${JSON.stringify(t.name + key.slice(1))});`)
            .join('\n');
        })
        .join('\n'),
    );
    expect(await exec(process.execPath, [probe], app), log).toBe(0);
  }, 60_000);
});

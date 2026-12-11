import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findLayerViolations } from '../../tools/scripts/layers.ts';
import {
  REPO_ROOT,
  listPackageDirs,
  readJson,
  readManifest,
  readPackageInfo,
} from '../../tools/scripts/workspace.ts';

const dirs = listPackageDirs();
const rootManifest = readJson(join(REPO_ROOT, 'package.json')) as { version: string };

describe('workspace', () => {
  it('contains every package (STEP 1, plus language-service from milestone 12b)', () => {
    expect(dirs.map((d) => basename(d))).toEqual(
      [
        'animations',
        'cli',
        'common',
        'compiler',
        'compiler-analysis',
        'compiler-ast',
        'compiler-codegen',
        'compiler-optimizer',
        'compiler-parser',
        'core',
        'devtools',
        'di',
        'forms',
        'hydration',
        'http',
        'i18n',
        'language-service',
        'platform-browser',
        'platform-server',
        'reactivity',
        'router',
        'runtime',
        'ssr',
        'testing',
      ].sort(),
    );
  });

  it('satisfies the layering rules', () => {
    expect(findLayerViolations(dirs.map(readPackageInfo))).toEqual([]);
  });

  it('lists every package in the root tsconfig references', () => {
    const refs = readJson(join(REPO_ROOT, 'tsconfig.json')) as { references: { path: string }[] };
    const packageRefs = refs.references.filter((r) => r.path.startsWith('./packages/'));
    expect(packageRefs.map((r) => basename(r.path)).sort()).toEqual(dirs.map((d) => basename(d)));
    // Besides packages: the editor extensions (private, not published).
    expect(refs.references.filter((r) => !packageRefs.includes(r)).map((r) => r.path)).toEqual([
      './editors/vscode',
    ]);
  });
});

describe.each(dirs.map((d) => [basename(d), d] as const))('@lipi-js/%s', (name, dir) => {
  const manifest = readManifest(dir) as ReturnType<typeof readManifest> & Record<string, unknown>;

  it('follows the package manifest conventions', () => {
    expect(manifest.name).toBe(`@lipi-js/${name}`);
    expect(manifest.version).toBe(rootManifest.version); // lockstep versioning (ADR-012)
    expect(manifest['type']).toBe('module');
    expect(manifest['sideEffects']).toBe(false);
    expect(manifest['license']).toBe('MIT');
    expect(manifest['exports']).toMatchObject({
      '.': {
        '@lipi-js/source': './src/index.ts',
        types: './dist/index.d.ts',
        default: './dist/index.js',
      },
    });
    expect(existsSync(join(dir, 'README.md'))).toBe(true);
  });

  it('exports a VERSION matching its manifest', async () => {
    const mod = (await import(join(dir, 'src/index.ts'))) as { VERSION: string };
    expect(mod.VERSION).toBe(manifest.version);
  });
});

import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  compareSemver,
  distTag,
  publishManifest,
  releaseChangelog,
  releasePackages,
  releaseProblems,
  setSourceVersion,
  stagePackage,
  type PackageManifest,
} from '../../tools/scripts/release.ts';

describe('versions', () => {
  it('orders semantic versions by precedence', () => {
    const ordered = [
      '0.9.0',
      '1.0.0-alpha',
      '1.0.0-alpha.1',
      '1.0.0-alpha.beta',
      '1.0.0-beta.2',
      '1.0.0-beta.11',
      '1.0.0-rc.1',
      '1.0.0',
      '1.0.1',
      '1.10.0',
    ];
    for (let i = 1; i < ordered.length; i++) {
      expect(compareSemver(ordered[i - 1] ?? '', ordered[i] ?? '')).toBeLessThan(0);
      expect(compareSemver(ordered[i] ?? '', ordered[i - 1] ?? '')).toBeGreaterThan(0);
    }
    expect(compareSemver('1.2.3', '1.2.3')).toBe(0);
    expect(() => compareSemver('1.2', '1.2.3')).toThrow(/Not a semantic version: '1.2'/);
  });

  it('publishes prereleases under the next tag', () => {
    expect(distTag('1.0.0')).toBe('latest');
    expect(distTag('1.0.0-rc.1')).toBe('next');
  });

  it('rewrites the VERSION constant', () => {
    const text = "/** Version. */\nexport const VERSION = '0.0.0';\n";
    expect(setSourceVersion(text, '1.0.0')).toBe(
      "/** Version. */\nexport const VERSION = '1.0.0';\n",
    );
    expect(() => setSourceVersion('export const X = 1;', '1.0.0')).toThrow(/No `export const/);
  });

  it('dates the Unreleased changelog section and opens a new one', () => {
    const text =
      '# Changelog\n\n## [Unreleased]\n\n### Added\n\n- A thing.\n\n## [0.1.0] - 2026-01-01\n';
    expect(releaseChangelog(text, '0.2.0', '2026-12-11')).toBe(
      '# Changelog\n\n## [Unreleased]\n\n## [0.2.0] - 2026-12-11\n\n### Added\n\n- A thing.\n\n## [0.1.0] - 2026-01-01\n',
    );
    expect(() => releaseChangelog(text, '0.1.0', '2026-12-11')).toThrow(/already has a section/);
    expect(() => releaseChangelog('## [Unreleased]\n\n## [0.1.0]\n', '0.2.0', 'd')).toThrow(
      /is empty/,
    );
    expect(() => releaseChangelog('# Changelog\n', '0.2.0', 'd')).toThrow(/no '## \[Unreleased\]'/);
  });
});

describe('published manifests', () => {
  const manifest: PackageManifest = {
    name: '@lipi-js/example',
    version: '0.0.0',
    license: 'MIT',
    exports: {
      '.': {
        '@lipi-js/source': './src/index.ts',
        types: './dist/index.d.ts',
        default: './dist/index.js',
      },
      './package.json': './package.json',
    },
    dependencies: { '@lipi-js/core': 'workspace:*', other: '^1.0.0' },
    devDependencies: { '@lipi-js/testing': 'workspace:*' },
    scripts: { build: 'tsc' },
  };

  it('drop the source condition and dev-only fields, and pin @lipi-js/* versions', () => {
    const published = publishManifest(manifest, '1.2.3');
    expect(published).toEqual({
      name: '@lipi-js/example',
      version: '1.2.3',
      license: 'MIT',
      exports: {
        '.': { types: './dist/index.d.ts', default: './dist/index.js' },
        './package.json': './package.json',
      },
      dependencies: { '@lipi-js/core': '1.2.3', other: '^1.0.0' },
      publishConfig: { access: 'public', tag: 'latest' },
    });
    expect(JSON.stringify(published)).not.toMatch(/workspace:|@lipi-js\/source/);
  });
});

describe('the workspace', () => {
  const packages = releasePackages();

  it('has no release errors', () => {
    expect(releaseProblems(packages).errors).toEqual([]);
  });

  it('lists dependencies before their dependents', () => {
    const position = new Map(packages.map((p, i) => [p.manifest.name, i]));
    for (const p of packages) {
      for (const dep of Object.keys(p.manifest.dependencies ?? {})) {
        if (position.has(dep))
          expect(position.get(dep)).toBeLessThan(position.get(p.manifest.name) ?? -1);
      }
    }
  });

  it('marks nothing stable before 1.0.0, and only the compiler stages internal', () => {
    const marked = packages.map((p) => ({
      ...p,
      manifest: { ...p.manifest, lipi: { stability: 'stable' } },
    }));
    expect(releaseProblems(marked).errors).toContain(
      '@lipi-js/core: is marked stable, but nothing is stable before 1.0.0.',
    );
    const internal = packages.filter((p) => p.manifest.lipi?.stability === 'internal');
    expect(internal.map((p) => p.manifest.name).sort()).toEqual([
      '@lipi-js/compiler-analysis',
      '@lipi-js/compiler-ast',
      '@lipi-js/compiler-codegen',
      '@lipi-js/compiler-optimizer',
      '@lipi-js/compiler-parser',
    ]);
  });

  it('reports a package whose version drifts from the others', () => {
    const [first, ...rest] = packages;
    if (!first) throw new Error('no packages');
    const drifted = [{ ...first, manifest: { ...first.manifest, version: '9.9.9' } }, ...rest];
    expect(releaseProblems(drifted).errors).toContain(
      `${first.manifest.name}: version 9.9.9 differs from the workspace version ${first.manifest.version}.`,
    );
  });
});

describe('staging', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lipi-stage-'));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('copies the built files, README and LICENSE, without source maps', () => {
    const router = releasePackages().find((p) => p.manifest.name === '@lipi-js/router');
    if (!router) throw new Error('@lipi-js/router not found');
    stagePackage(router, '1.0.0', dir);
    expect(readdirSync(dir).sort()).toEqual([
      'LICENSE',
      'README.md',
      'dist',
      'lipi-metadata.json',
      'package.json',
    ]);
    const files = readdirSync(join(dir, 'dist'), { recursive: true, encoding: 'utf8' });
    expect(files).toContain('index.js');
    expect(files).toContain('index.d.ts');
    expect(files.filter((f) => f.endsWith('.map'))).toEqual([]);
    expect(readFileSync(join(dir, 'dist/index.js'), 'utf8')).not.toContain('sourceMappingURL');
    expect(existsSync(join(dir, 'src'))).toBe(false);
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as PackageManifest;
    expect(manifest.version).toBe('1.0.0');
    expect(manifest.dependencies?.['@lipi-js/core']).toBe('1.0.0');
  });
});

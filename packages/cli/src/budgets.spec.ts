import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkBudgets } from './budgets.js';
import { loadConfig, parseSize } from './config.js';
import { formatBytes, initialFiles, outputFiles, type OutputFile } from './vite.js';

const file = (o: Partial<OutputFile> & { fileName: string }): OutputFile => ({
  kind: o.fileName.endsWith('.css') ? 'style' : 'script',
  name: o.fileName.replace(/\..*$/, ''),
  raw: 1000,
  gzip: 400,
  isEntry: false,
  isDynamicEntry: false,
  imports: [],
  css: [],
  modules: {},
  ...o,
});

const files = [
  file({
    fileName: 'index.js',
    isEntry: true,
    imports: ['shared.js'],
    css: ['index.css'],
    gzip: 50_000,
  }),
  file({ fileName: 'shared.js', gzip: 20_000 }),
  file({ fileName: 'index.css', gzip: 2_000 }),
  file({
    fileName: 'lazy.js',
    isDynamicEntry: true,
    imports: ['shared.js'],
    gzip: 30_000,
    raw: 90_000,
  }),
  file({ fileName: 'index.html', kind: 'other', gzip: 300 }),
];

describe('budgets', () => {
  it('finds the initial files through static imports and CSS', () => {
    expect(initialFiles(files).map((f) => f.fileName)).toEqual([
      'index.js',
      'shared.js',
      'index.css',
    ]);
  });

  it('reports ok, warnings and errors per budget type', () => {
    const results = checkBudgets(
      [
        { type: 'initial', maximumWarning: '60kB', maximumError: '100kB' },
        { type: 'bundle', name: 'lazy', maximumError: 25_000 },
        { type: 'bundle', name: 'lazy', maximumError: '100kB', compression: 'raw' },
        { type: 'anyScript', maximumWarning: '40kB' },
        { type: 'all', maximumError: '1MB' },
        { type: 'bundle', name: 'missing', maximumError: 1 },
      ],
      files,
    );
    expect(results.map((r) => r.level)).toEqual([
      'warning', // initial 72 kB > 60 kB
      'error', // lazy 30 kB > 25 kB
      'ok', // raw 90 kB < 100 kB
      'warning', // index.js 50 kB > 40 kB
      'ok', // shared.js
      'ok', // lazy.js
      'ok', // all
      'error', // no chunk named missing
    ]);
    expect(results[0]?.message).toBe(
      'initial is 72.00 kB gzip, over the warning budget of 60.00 kB (initial).',
    );
    expect(results.at(-1)?.message).toMatch(/no script chunk named 'missing'/);
  });

  it('parses sizes', () => {
    expect(parseSize('150kB', 'x')).toBe(150_000);
    expect(parseSize('1.5 MB', 'x')).toBe(1_500_000);
    expect(parseSize('2KiB', 'x')).toBe(2048);
    expect(parseSize(42, 'x')).toBe(42);
    expect(() => parseSize('big', 'here')).toThrow(/here: 'big' is not a size/);
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(1500)).toBe('1.50 kB');
    expect(formatBytes(2_500_000)).toBe('2.50 MB');
  });

  it('normalizes Vite output', () => {
    const out = outputFiles({
      output: [
        {
          type: 'chunk',
          fileName: 'a.js',
          name: 'a',
          code: 'x'.repeat(100),
          isEntry: true,
          isDynamicEntry: false,
          imports: ['b.js'],
          modules: { '/src/a.ts': { renderedLength: 90 } },
          viteMetadata: { importedCss: new Set(['a.css']) },
        },
        { type: 'asset', fileName: 'a.css', names: ['a.css'], source: 'body{}' },
      ],
    });
    expect(out[0]).toMatchObject({
      kind: 'script',
      raw: 100,
      css: ['a.css'],
      modules: { '/src/a.ts': 90 },
    });
    expect(out[0]?.gzip).toBeLessThan(100);
    expect(out[1]).toMatchObject({ kind: 'style', name: 'a.css', raw: 6 });
  });
});

describe('loadConfig', () => {
  const dirs: string[] = [];
  const project = (name: string, content: string): string => {
    const dir = mkdtempSync(join(tmpdir(), 'lipi-config-'));
    dirs.push(dir);
    writeFileSync(join(dir, name), content);
    return dir;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('loads TypeScript, JavaScript and JSON configs, or nothing', async () => {
    expect(
      await loadConfig(
        project('lipi.config.ts', `const prefix: string = 'ts';\nexport default { prefix };\n`),
      ),
    ).toEqual({ prefix: 'ts' });
    expect(
      await loadConfig(project('lipi.config.mjs', `export default { prefix: 'js' };`)),
    ).toEqual({
      prefix: 'js',
    });
    expect(await loadConfig(project('lipi.config.json', `{ "sourceRoot": "lib" }`))).toEqual({
      sourceRoot: 'lib',
    });
    expect(await loadConfig(project('other.txt', ''))).toEqual({});
  });

  it('rejects invalid configs with the file and the problem', async () => {
    const bad = async (config: unknown, message: RegExp) => {
      await expect(loadConfig(project('lipi.config.json', JSON.stringify(config)))).rejects.toThrow(
        message,
      );
    };
    await bad(null, /must export an object/);
    await bad({ prefix: 'App' }, /'prefix' must be lower-case/);
    await bad(
      { budgets: [{ type: 'huge', maximumError: 1 }] },
      /budgets\[0\]: unknown type 'huge'/,
    );
    await bad({ budgets: [{ type: 'bundle', maximumError: 1 }] }, /needs a 'name'/);
    await bad({ budgets: [{ type: 'all' }] }, /set maximumWarning/);
    await bad({ budgets: [{ type: 'all', maximumError: 'lots' }] }, /'lots' is not a size/);
  });
});

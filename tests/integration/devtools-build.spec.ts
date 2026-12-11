/**
 * Devtools must not reach production bundles when enabled behind
 * `import.meta.env.DEV` (the documented pattern).
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../../tools/scripts/workspace.ts';

const MARKERS = ['LIPI devtools', '__LIPI_DEVTOOLS__', 'data-lipi-devtools'];

type BuildOutput = { output: { type: string; code?: string }[] };
type BuildResult = BuildOutput[] | BuildOutput;

async function bundle(entry: string, mode: 'production' | 'development'): Promise<string> {
  const { build } = await import('vite');
  // Vite derives import.meta.env.DEV from NODE_ENV, which Vitest sets to 'test';
  // a real `vite build` runs with 'production'.
  const previous = process.env['NODE_ENV'];
  process.env['NODE_ENV'] = mode;
  let result: BuildResult;
  try {
    result = (await build({
      configFile: false,
      root: REPO_ROOT,
      logLevel: 'silent',
      mode,
      build: {
        write: false,
        minify: false,
        target: 'es2022',
        lib: {
          entry: join(REPO_ROOT, 'tests/integration/fixtures/devtools-build', entry),
          formats: ['es'],
        },
      },
    })) as BuildResult;
  } finally {
    process.env['NODE_ENV'] = previous;
  }
  const outputs = Array.isArray(result) ? result : [result];
  return outputs.flatMap((o) => o.output.map((chunk) => chunk.code ?? '')).join('\n');
}

describe('devtools in builds', () => {
  for (const entry of ['static.ts', 'dynamic.ts']) {
    it(`${entry}: absent from production, present in development`, async () => {
      const production = await bundle(entry, 'production');
      for (const marker of MARKERS) expect(production, marker).not.toContain(marker);
      const development = await bundle(entry, 'development');
      expect(development).toContain('LIPI devtools');
    }, 60_000);
  }
});

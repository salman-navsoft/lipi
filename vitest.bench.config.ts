import { defineConfig } from 'vitest/config';
import { standardDecorators } from './tools/build/vite-standard-decorators.ts';

/**
 * Benchmarks measure the *built* packages, loaded natively by Node:
 * - no `@lipi-js/source` condition, so `@lipi-js/*` resolves to `dist/`;
 * - `dist/` is externalized, so Vitest's module runner does not wrap exports
 *   in getters (which would distort micro-benchmark results).
 * `pnpm bench` builds first.
 */
export default defineConfig({
  plugins: [standardDecorators()],
  test: {
    // The persistent module cache is keyed by source text only; it would
    // serve stale output after changes to the compiler plugin in this repo.
    fsModuleCache: false,
    // The default reporter hides benchmark tables in non-interactive output.
    reporters: ['verbose'],
    include: ['packages/*/src/**/*.bench.ts', 'benchmarks/**/*.bench.ts'],
    benchmark: {
      include: ['packages/*/src/**/*.bench.ts', 'benchmarks/**/*.bench.ts'],
    },
    server: { deps: { external: [/\/packages\/[^/]+\/dist\//] } },
  },
});

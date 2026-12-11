import { defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';
import { lipi } from '@lipi-js/compiler';
import { standardDecorators } from './tools/build/vite-standard-decorators.ts';

/** Apps and integration tests are compiled by LIPI; package unit tests exercise uncompiled decorators. */
const compiled = (file: string): boolean => /\/(examples|tests)\//.test(file);

/**
 * Tests run against package sources, not `dist`: the `@lipi-js/source` export
 * condition maps `@lipi-js/*` imports to `src/index.ts`, so no build is needed
 * before testing. `pnpm check:exports` separately verifies the built output.
 */
const conditions = ['@lipi-js/source', ...defaultServerConditions];

export default defineConfig({
  plugins: [lipi({ include: compiled }), standardDecorators({ exclude: compiled })],
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    // The persistent module cache is keyed by source text only; it would
    // serve stale output after changes to the compiler plugin in this repo.
    fsModuleCache: false,
    include: [
      'packages/*/src/**/*.spec.ts',
      'editors/*/src/**/*.spec.ts',
      'tests/unit/**/*.spec.ts',
      'tests/integration/**/*.spec.ts',
      // Runs lipi new + install + build/test/lint/serve in a temp directory (about a minute).
      'tests/e2e/**/*.spec.ts',
    ],
    // Real-browser suites run separately: pnpm test:browser.
    exclude: ['**/node_modules/**', '**/*.browser.spec.ts'],
  },
});

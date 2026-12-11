import { playwright } from '@vitest/browser-playwright';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';
import { lipi } from '@lipi-js/compiler';
import { lipiSsr } from '@lipi-js/ssr';
import { mockApi } from './examples/http/mock-api.ts';
import { usersApi } from './examples/ssr/users-api.ts';
import { standardDecorators } from './tools/build/vite-standard-decorators.ts';

/** Apps and integration tests are compiled by LIPI; package unit tests exercise uncompiled decorators. */
const compiled = (file: string): boolean => /\/(examples|tests)\//.test(file);

/**
 * Real-browser tests (`*.browser.spec.ts`), run in headless Chrome through
 * Playwright. Uses the locally installed Google Chrome (`channel: 'chrome'`),
 * so no browser download is needed. Run with `pnpm test:browser`.
 */
export default defineConfig({
  // mockApi()/usersApi(): the http and ssr examples' in-memory APIs, for their browser tests.
  plugins: [
    lipi({ include: compiled }),
    standardDecorators({ exclude: compiled }),
    // usersApi() first: mockApi() answers every other /api/* path itself.
    usersApi(),
    mockApi(),
    // Server rendering of the ssr example under /__ssr (see its browser spec).
    lipiSsr({
      entry: '/examples/ssr/src/main.server.ts',
      index: 'examples/ssr/index.html',
      base: '/__ssr',
    }),
  ],
  resolve: { conditions: ['@lipi-js/source', ...defaultClientConditions] },
  test: {
    // The persistent module cache is keyed by source text only; it would
    // serve stale output after changes to the compiler plugin in this repo.
    fsModuleCache: false,
    include: [
      'packages/*/src/**/*.browser.spec.ts',
      'examples/*/src/**/*.browser.spec.ts',
      'tests/browser/**/*.browser.spec.ts',
    ],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({ launchOptions: { channel: 'chrome' } }),
      instances: [{ browser: 'chromium' }],
    },
  },
});

import { lipi } from '@lipi/compiler';
import { lipiSsr } from '@lipi/ssr';
import { defaultClientConditions, defineConfig } from 'vite';
import { usersApi } from './users-api.ts';

export default defineConfig({
  // usersApi(): /api/users in dev; lipiSsr(): pages are rendered on the server in dev.
  plugins: [lipi(), usersApi(), lipiSsr({ entry: '/src/main.server.ts' })],
  resolve: { conditions: ['@lipi/source', ...defaultClientConditions] },
});

import { lipi } from '@lipijs/compiler';
import { lipiSsr } from '@lipijs/ssr';
import { defaultClientConditions, defineConfig } from 'vite';
import { usersApi } from './users-api.ts';

export default defineConfig({
  // usersApi(): /api/users in dev; lipiSsr(): pages are rendered on the server in dev.
  plugins: [lipi(), usersApi(), lipiSsr({ entry: '/src/main.server.ts' })],
  resolve: { conditions: ['@lipijs/source', ...defaultClientConditions] },
});

import { lipi } from '@lipi-js/compiler';
import { defaultClientConditions, defineConfig } from 'vite';
import { mockApi } from './mock-api.ts';

export default defineConfig({
  // mockApi() serves /api/* from memory in `vite dev` (see mock-api.ts).
  plugins: [lipi(), mockApi()],
  // Resolve @lipi-js/* to their TypeScript sources so changes in the framework
  // packages are picked up without rebuilding them. (The compiler plugin
  // itself is loaded from its build output: run `pnpm build` once first.)
  resolve: { conditions: ['@lipi-js/source', ...defaultClientConditions] },
});

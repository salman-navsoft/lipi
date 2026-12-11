import { lipi } from '@lipi-js/compiler';
import { defaultClientConditions, defineConfig } from 'vite';

export default defineConfig({
  plugins: [lipi()],
  // Resolve @lipi-js/* to their TypeScript sources so changes in the framework
  // packages are picked up without rebuilding them. (The compiler plugin
  // itself is loaded from its build output: run `pnpm build` once first.)
  resolve: { conditions: ['@lipi-js/source', ...defaultClientConditions] },
});

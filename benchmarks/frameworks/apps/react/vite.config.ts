import { defineConfig } from 'vite';

// JSX is compiled by Vite itself (Oxc) with React's automatic runtime; the
// React plugin only adds Fast Refresh, which a production build doesn't use.
export default defineConfig({
  base: './',
  oxc: { jsx: { runtime: 'automatic' } },
  build: { reportCompressedSize: false },
});

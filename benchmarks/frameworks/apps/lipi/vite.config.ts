import { lipi } from '@lipijs/compiler';
import { defineConfig } from 'vite';

// Built from the packages' production output (no `@lipijs/source` condition),
// served from /lipi/ by the benchmark runner.
export default defineConfig({
  plugins: [lipi()],
  base: './',
  build: { reportCompressedSize: false },
});

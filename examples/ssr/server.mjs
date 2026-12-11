// Production server: `pnpm build && pnpm start`. Serves dist/client and renders pages
// with the server build. The users API is not part of this example's production
// server: point the app at a real API (or run `pnpm dev`).
import { createServer } from 'node:http';
import { createRequestHandler } from '@lipi-js/ssr';
import { render } from './dist/server/main.server.js';

const port = Number(process.env.PORT ?? 3000);
const handler = createRequestHandler({
  clientDir: new URL('./dist/client', import.meta.url).pathname,
  render,
  origin: process.env.ORIGIN ?? `http://localhost:${port}`,
});
createServer((req, res) => void handler(req, res)).listen(port, () => {
  console.log(`http://localhost:${port}`);
});

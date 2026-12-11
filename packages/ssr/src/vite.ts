/**
 * `lipiSsr()`: server rendering in Vite's dev server.
 */
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { requestUrl, type RenderFn } from './handler.js';

/** The parts of Vite's dev server the plugin uses (no Vite import needed). */
interface DevServer {
  config: { root: string };
  middlewares: {
    use(
      fn: (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => void,
    ): void;
  };
  resolvedUrls?: { local: string[] } | null;
  httpServer?: { address(): unknown } | null;
  transformIndexHtml(url: string, html: string): Promise<string>;
  ssrLoadModule(id: string): Promise<Record<string, unknown>>;
  ssrFixStacktrace?(error: Error): void;
}

/** Options for `lipiSsr()`, the Vite plugin that renders pages on the dev server. */
export interface LipiSsrOptions {
  /** The server entry, exporting `render(url, document)`. Default: `/src/main.server.ts`. */
  readonly entry?: string;
  /** The page template, relative to the root. Default: `index.html`. */
  readonly index?: string;
  /**
   * Only render requests under this path prefix (removed before rendering),
   * e.g. `/__ssr` for tests. Default: every page request.
   */
  readonly base?: string;
  /**
   * Origin that relative HTTP requests resolve against while rendering.
   * Default: the dev server's own address.
   */
  readonly origin?: string;
}

function serverOrigin(server: DevServer): string {
  const local = server.resolvedUrls?.local[0];
  if (local !== undefined) return new URL(local).origin;
  const address = server.httpServer?.address();
  if (typeof address === 'object' && address !== null && 'port' in address) {
    return `http://localhost:${String((address as { port: number }).port)}`;
  }
  return 'http://localhost:5173';
}

/** Whether a request asks for a page (not a file, module or Vite endpoint). */
function isPageRequest(req: IncomingMessage, pathname: string): boolean {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (
    pathname.startsWith('/@') ||
    pathname.startsWith('/__') ||
    pathname.startsWith('/node_modules/')
  )
    return false;
  const last = pathname.split('/').pop() ?? '';
  if (last.includes('.') && !last.endsWith('.html')) return false;
  return (req.headers.accept ?? '').includes('text/html') || req.headers.accept === undefined;
}

/**
 * Vite plugin: renders page requests on the server in `vite dev`, using
 * the entry's `render(url, document)`. Static assets, modules and
 * `/api`-style requests handled by other middleware pass through.
 */
export function lipiSsr(options: LipiSsrOptions = {}): {
  name: string;
  apply: 'serve';
  configureServer(server: DevServer): void;
} {
  const entry = options.entry ?? '/src/main.server.ts';
  const base = options.base?.replace(/\/$/, '');
  return {
    name: 'lipi:ssr',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const raw = requestUrl(req.url ?? '/', 'http://localhost');
          if (raw === null) {
            next();
            return;
          }
          let pathname = raw.pathname;
          if (base !== undefined) {
            if (pathname !== base && !pathname.startsWith(`${base}/`)) {
              next();
              return;
            }
            pathname = pathname.slice(base.length) || '/';
          } else if (!isPageRequest(req, pathname) || pathname.startsWith('/api/')) {
            next();
            return;
          }
          const origin = options.origin ?? serverOrigin(server);
          const url = requestUrl(pathname + raw.search, origin);
          if (url === null) {
            next();
            return;
          }
          try {
            const template = readFileSync(
              join(server.config.root, options.index ?? 'index.html'),
              'utf8',
            );
            const document = await server.transformIndexHtml(url.pathname, template);
            const mod = await server.ssrLoadModule(entry);
            const render = mod['render'] as RenderFn | undefined;
            if (typeof render !== 'function') {
              throw new Error(`LIPI-S020: ${entry} must export a render(url, document) function.`);
            }
            const result = await render(url.href, document);
            res.writeHead(result.status, {
              'Content-Type': 'text/html; charset=utf-8',
              ...result.headers,
            });
            res.end(result.html);
          } catch (error) {
            if (error instanceof Error) server.ssrFixStacktrace?.(error);
            next(error);
          }
        })();
      });
    },
  };
}

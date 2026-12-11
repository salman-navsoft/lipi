/**
 * A Node request handler for production: static files from the client build,
 * server rendering for everything else.
 */
import { createReadStream, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

/** The server entry's render function: `(url, document) => renderApplication(App, { url, document })`. */
export type RenderFn = (
  url: string,
  document: string,
) => Promise<{ html: string; status: number; headers: Readonly<Record<string, string>> }>;

/** Options for `createRequestHandler()`. */
export interface RequestHandlerOptions {
  /** The client build directory (with index.html and assets/). */
  readonly clientDir: string;
  readonly render: RenderFn;
  /**
   * The public origin, e.g. `https://example.com`. Relative HTTP requests made
   * while rendering resolve against it. It is configured, never taken from
   * the request's Host header (which clients control).
   */
  readonly origin: string;
  /** Called with rendering errors (default: console.error). The response is a plain 500. */
  readonly onError?: (error: unknown, url: string) => void;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
};

/**
 * The file under `root` for a URL path, or null. Rejects anything that
 * would leave `root` (`..`, encoded separators, null bytes) and dotfiles.
 */
export function staticFile(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const parts = decoded.split('/').filter((p) => p !== '');
  if (parts.some((p) => p === '..' || p.startsWith('.'))) return null;
  const base = resolve(root);
  const file = resolve(base, ...parts);
  if (file !== base && !file.startsWith(base + sep)) return null;
  try {
    return statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

/**
 * The URL of a request on `origin`. Only origin-form request targets
 * (`/path?query`) are accepted, and leading slashes or backslashes are
 * collapsed, so a target such as `http://other/`, `//other/` or `/\\other/`
 * can never name another host. Returns null for any other target.
 */
export function requestUrl(target: string, origin: string): URL | null {
  if (!target.startsWith('/')) return null;
  let url: URL;
  try {
    url = new URL(target.replace(/^[/\\]+/, '/'), origin);
  } catch {
    return null;
  }
  // Dot segments can leave a pathname that starts with `//` (`/.//other`).
  url.pathname = url.pathname.replace(/^\/{2,}/, '/');
  return url.origin === new URL(origin).origin ? url : null;
}

/**
 * `(req, res) => Promise<void>` for `http.createServer`, Express or
 * similar. GET/HEAD requests for files in `clientDir` are served from disk
 * (files in `assets/` with long-lived caching); other GET/HEAD requests
 * are rendered. Other methods get 405; request targets that aren't a path
 * (`GET http://host/…`, `GET //host/…`) get 400.
 */
export function createRequestHandler(
  options: RequestHandlerOptions,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const clientDir = resolve(options.clientDir);
  const index = readFileSync(join(clientDir, 'index.html'), 'utf8');
  const origin = new URL(options.origin).origin;
  const indexFile = join(clientDir, 'index.html');
  const onError =
    options.onError ??
    ((error: unknown, url: string) => {
      console.error(`Rendering ${url} failed:`, error);
    });

  return async (req, res) => {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const url = requestUrl(req.url ?? '/', origin);
    if (url === null) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Bad Request');
      return;
    }
    // The page shell is never served as is: its URLs are rendered.
    const found = staticFile(clientDir, url.pathname);
    const file = found === indexFile ? null : found;
    if (file !== null) {
      const immutable = url.pathname.startsWith('/assets/');
      res.writeHead(200, {
        'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      if (method === 'HEAD') res.end();
      else createReadStream(file).pipe(res);
      return;
    }
    try {
      const result = await options.render(url.href, index);
      res.writeHead(result.status, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        ...result.headers,
      });
      res.end(method === 'HEAD' ? undefined : result.html);
    } catch (error) {
      onError(error, url.pathname);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
    }
  };
}

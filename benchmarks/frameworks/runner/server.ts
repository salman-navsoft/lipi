import { readFile, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, resolve, sep } from 'node:path';

/**
 * A minimal static server for the built benchmark apps: `/<app>/…` is
 * served from `<app dir>/dist/…`. It binds to 127.0.0.1 only, answers GET
 * and HEAD only, and never serves a file outside an app's `dist` folder.
 */

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

/**
 * Maps a request path to a file inside one of the roots, or returns null.
 * Rejects unknown apps, encoded separators, NUL bytes and any path that
 * resolves outside the app's root (`..` traversal).
 */
export function resolveRequestPath(
  pathname: string,
  roots: ReadonlyMap<string, string>,
): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const match = /^\/([a-z0-9-]+)(\/.*)?$/.exec(decoded);
  if (match === null) return null;
  const root = roots.get(match[1] as string);
  if (root === undefined) return null;
  let rest = match[2] ?? '/';
  if (rest.endsWith('/')) rest += 'index.html';
  const file = resolve(root, `.${rest}`);
  return file.startsWith(root + sep) ? file : null;
}

export interface StaticServer {
  readonly origin: string;
  close(): Promise<void>;
}

/** Serves each `[app id, dist dir]` under `/<app id>/` on a free local port. */
export async function startStaticServer(apps: ReadonlyMap<string, string>): Promise<StaticServer> {
  const roots = new Map([...apps].map(([id, dir]) => [id, resolve(dir)]));
  const server: Server = createServer((request, response) => {
    void (async () => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { allow: 'GET, HEAD' }).end();
        return;
      }
      const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
      const file = resolveRequestPath(pathname, roots);
      if (file === null || !(await stat(file).catch(() => null))?.isFile()) {
        response.writeHead(404).end();
        return;
      }
      const body = await readFile(file);
      response.writeHead(200, {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'content-length': body.length,
        'cache-control': 'no-store',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    })().catch(() => {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', done);
  });
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((done) => {
        server.close(() => {
          done();
        });
      }),
  };
}

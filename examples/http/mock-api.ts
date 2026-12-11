/**
 * A small in-memory REST API for the http example and its browser tests,
 * served by Vite's dev server (never part of a build).
 *
 * - GET    /api/notes?q=text   list (filtered); sets the XSRF-TOKEN cookie
 * - POST   /api/notes          create; requires the X-XSRF-TOKEN header (403 otherwise)
 * - DELETE /api/notes/:id      delete; requires the header too
 * - GET    /api/slow?ms=500    answers after a delay (for timeouts and aborts)
 * - GET    /api/drip           sends the body slowly (abort while reading)
 * - GET    /api/fail           500 with a JSON error body
 * - ANY    /api/echo           answers with the method, headers, query and body it got
 * - POST   /api/reset          restores the initial notes
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

interface Note {
  id: number;
  text: string;
}

const INITIAL: Note[] = [
  { id: 1, text: 'Learn LIPI signals' },
  { id: 2, text: 'Try httpResource' },
];

export function mockApi(): Plugin {
  let notes = INITIAL.map((n) => ({ ...n }));
  let nextId = 3;
  let token = 'token-1';

  const send = (res: ServerResponse, status: number, body: unknown): void => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(body));
  };
  const readJson = (req: IncomingMessage): Promise<unknown> =>
    new Promise((resolve, reject) => {
      let data = '';
      req.on('data', (chunk: Buffer) => (data += chunk.toString()));
      req.on('end', () => {
        try {
          resolve(data === '' ? null : JSON.parse(data));
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    });
  const xsrfOk = (req: IncomingMessage): boolean => req.headers['x-xsrf-token'] === token;

  return {
    name: 'lipi-example-mock-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const url = new URL(req.url ?? '/', 'http://localhost');
          if (!url.pathname.startsWith('/api/')) {
            next();
            return;
          }
          const path = url.pathname.slice('/api'.length);
          if (req.method === 'POST' && path === '/reset') {
            notes = INITIAL.map((n) => ({ ...n }));
            nextId = 3;
            token = `token-${String(Date.now())}`;
            send(res, 204, null);
            return;
          }
          if (req.method === 'GET' && path === '/notes') {
            res.setHeader('Set-Cookie', `XSRF-TOKEN=${token}; Path=/; SameSite=Strict`);
            const q = (url.searchParams.get('q') ?? '').toLowerCase();
            send(
              res,
              200,
              notes.filter((n) => n.text.toLowerCase().includes(q)),
            );
            return;
          }
          if (req.method === 'POST' && path === '/notes') {
            if (!xsrfOk(req)) {
              send(res, 403, { message: 'Missing or wrong XSRF token' });
              return;
            }
            const body = (await readJson(req)) as { text?: unknown } | null;
            if (typeof body?.text !== 'string' || body.text.trim() === '') {
              send(res, 400, { message: 'Text is required' });
              return;
            }
            const note = { id: nextId++, text: body.text.trim() };
            notes.push(note);
            send(res, 201, note);
            return;
          }
          const del = /^\/notes\/(\d+)$/.exec(path);
          if (req.method === 'DELETE' && del) {
            if (!xsrfOk(req)) {
              send(res, 403, { message: 'Missing or wrong XSRF token' });
              return;
            }
            const id = Number(del[1]);
            const before = notes.length;
            notes = notes.filter((n) => n.id !== id);
            if (before === notes.length) send(res, 404, { message: 'No such note' });
            else send(res, 204, null);
            return;
          }
          if (req.method === 'GET' && path === '/slow') {
            const ms = Number(url.searchParams.get('ms') ?? '500');
            return void setTimeout(() => {
              send(res, 200, { slept: ms });
            }, ms);
          }
          if (req.method === 'GET' && path === '/drip') {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/plain');
            res.write('start ');
            const timer = setInterval(() => res.write('.'), 50);
            return void setTimeout(() => {
              clearInterval(timer);
              res.end(' end');
            }, 2000);
          }
          if (path === '/echo') {
            const body = await new Promise<string>((resolve) => {
              let data = '';
              req.on('data', (chunk: Buffer) => (data += chunk.toString()));
              req.on('end', () => {
                resolve(data);
              });
            });
            send(res, 200, {
              method: req.method,
              headers: req.headers,
              query: Object.fromEntries(url.searchParams),
              body,
            });
            return;
          }
          if (req.method === 'GET' && path === '/fail') {
            send(res, 500, { message: 'Something broke' });
            return;
          }
          send(res, 404, { message: `No route for ${req.method ?? ''} ${path}` });
        })().catch(next);
      });
    },
  };
}

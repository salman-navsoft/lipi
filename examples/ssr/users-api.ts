/** A tiny in-memory users API for the SSR example (Vite dev server only). */
import type { Plugin } from 'vite';

const USERS = [
  { id: 1, name: 'Ada Lovelace' },
  { id: 2, name: 'Grace Hopper' },
  { id: 3, name: 'Alan Turing' },
];

/** Requests served, for tests: GET /api/stats. */
let served = 0;

export function usersApi(): Plugin {
  return {
    name: 'lipi-example-users-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const send = (status: number, body: unknown): void => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };
        if (url.pathname === '/api/stats') {
          send(200, { served });
          return;
        }
        if (url.pathname === '/api/users') {
          served++;
          send(200, USERS);
          return;
        }
        const one = /^\/api\/users\/(\d+)$/.exec(url.pathname);
        if (one) {
          served++;
          const user = USERS.find((u) => u.id === Number(one[1]));
          if (user) send(200, user);
          else send(404, { message: 'No such user' });
          return;
        }
        next();
      });
    },
  };
}

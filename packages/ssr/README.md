# @lipi-js/ssr

Serving server-rendered LIPI applications: a Vite plugin for development
and a Node request handler for production. The rendering itself is
`renderApplication()` from `@lipi-js/platform-server`.

No dependencies (Vite is used through its plugin interface).

## Server entry

```ts
// src/main.server.ts
import { renderApplication } from '@lipi-js/platform-server';

export function render(url: string, document: string) {
  return renderApplication(AppComponent, { url, document, providers: appProviders() });
}
```

The browser entry bootstraps the same app with `provideClientHydration()`.

## Development: `lipiSsr()`

```ts
// vite.config.ts
plugins: [lipi(), lipiSsr({ entry: '/src/main.server.ts' })];
```

Page requests (GET or HEAD, HTML, not a file or a Vite module) are rendered
with the entry's `render(url, index.html)`. The response uses the status
and headers the app set. `/api/*` and requests handled by other middleware
pass through.

Options: `entry`, `index` (default `index.html`), `base` (only render
under a path prefix), and `origin` (default: the dev server's address).

## Production: `createRequestHandler()`

```bash
lipi build --ssr src/main.server.ts   # dist/client + dist/server
```

```js
// server.mjs
import { createServer } from 'node:http';
import { createRequestHandler } from '@lipi-js/ssr';
import { render } from './dist/server/main.server.js';

const handler = createRequestHandler({
  clientDir: new URL('./dist/client', import.meta.url).pathname,
  render,
  origin: 'https://example.com',
});
createServer((req, res) => void handler(req, res)).listen(3000);
```

- Files in `clientDir` are served from disk:
  - `assets/` (hashed names) with `Cache-Control: immutable`;
  - other files with `no-cache`;
  - with `X-Content-Type-Options: nosniff`.
- Everything else is rendered.
- `HEAD` is supported; other methods get 405.
- Rendering errors give a plain `500 Internal Server Error`, with no
  details sent to the client. They are passed to `onError` (default:
  `console.error`).

## Error codes

| Code        | Meaning                                                                    |
| ----------- | -------------------------------------------------------------------------- |
| `LIPI-S020` | The server entry used by `lipiSsr()` doesn't export a `render()` function. |

## Security

- **Origin:** `origin` is configured, never taken from the request's
  `Host` header. A client could set that header to make the server fetch
  data from another host.
- **Request targets:** only paths are accepted. `GET http://other.host/`
  gets 400; `//other.host/x` and `/\other.host/x` are paths on the
  configured origin (`/other.host/x`), never URLs of another host. The
  dev middleware applies the same rule.
- **Page shell:** `index.html` is always rendered, never sent as is
  (also for `/index.html/`, `/%69ndex.html` or `//index.html`).
- **Static files:** paths that would leave `clientDir` (`..`, encoded
  separators, backslashes, null bytes) and dotfiles are never served.
- **Transferred state:** it is serialized so it can't break out of its
  `<script>` element.

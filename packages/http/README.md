# @lipi-js/http

An HTTP client on `fetch`: typed methods, functional interceptors,
cancellation, timeouts, XSRF protection, signal-based `httpResource()`, and
a testing backend.

Dependencies: `@lipi-js/core`.

## Setup

```ts
import { provideHttpClient, withInterceptors } from '@lipi-js/http';

bootstrapApplication(App, { providers: [provideHttpClient(withInterceptors([auth]))] });
```

## HttpClient

```ts
const http = inject(HttpClient);

const users = await http.get<User[]>('/api/users', { params: { page: 2 } });
const created = await http.post<User>('/api/users', { name: 'Ada' });
const res = await http.get<User>('/api/me', { observe: 'response' }); // HttpResponse<User>
const csv = await http.get('/export', { responseType: 'text' }); // string
```

- **Methods:** `get`, `delete`, `head` and `options` take `(url, options)`;
  `post`, `put` and `patch` take `(url, body, options)`; `request(method,
url, options)` handles any method. `send(new HttpRequest(...))` sends a
  prepared request.
- **Results are Promises** (no RxJS). By default a method resolves with the
  body. With `observe: 'response'` it resolves with the `HttpResponse`
  (`status`, `headers`, `body`, `url`).
- **`responseType`:** `'json'` (default; an empty body gives `null`),
  `'text'`, `'blob'` or `'arraybuffer'`. The return types follow the
  options.
- **Options:**
  - `headers` (`HttpHeaders` or an object), `params` (`HttpParams` or an
    object; arrays repeat the key, `null` values are left out), `context`;
  - `withCredentials` (sends cookies cross-origin);
  - `timeout` (milliseconds) and `signal` (an `AbortSignal`).
- **Bodies:** plain objects, arrays, numbers and booleans are sent as JSON
  (`Content-Type: application/json`). Strings are sent as `text/plain`, and
  `HttpParams`/`URLSearchParams` as form-urlencoded. `FormData`, `Blob`,
  `ArrayBuffer` and streams are passed through, and the browser sets their
  type. A `Content-Type` you set yourself is kept.

### Errors

| Situation             | The Promise rejects with                                                       |
| --------------------- | ------------------------------------------------------------------------------ |
| Non-2xx status        | `HttpErrorResponse` (`status`, `headers`; `error` = parsed JSON body, or text) |
| Network failure       | `HttpErrorResponse` with `status: 0`, `error` = the fetch error                |
| `timeout` elapsed     | `HttpErrorResponse` with `status: 0`, `error` = a `TimeoutError` DOMException  |
| 2xx with invalid JSON | `HttpErrorResponse` with the 2xx status, `error: { error, text }`              |
| `signal` aborted      | The signal's `reason`, unchanged (as `fetch` does)                             |

Aborting also stops a response body that is still being read. JSON
responses may start with the `)]}',` anti-hijacking prefix, which is
removed.

## Interceptors

Interceptors are functions. They run in an injection context and can
change the request, the response, or both. They can also retry or answer
by themselves.

```ts
export const auth: HttpInterceptorFn = (req, next) =>
  next(req.clone({ setHeaders: { Authorization: `Bearer ${inject(Auth).token()}` } }));

export const retryOnce: HttpInterceptorFn = (req, next) =>
  next(req).catch((error) =>
    error instanceof HttpErrorResponse && error.status === 503 ? next(req) : Promise.reject(error),
  );
```

- They run in the order given: the first one sees the request first and the
  response last.
- `req.clone({ url, setHeaders, setParams, body, ... })` creates a changed
  copy (requests are immutable).
- `HttpContext` with `HttpContextToken` passes values from the caller to
  interceptors (for example, "skip auth for this request"). The context is
  never sent to the server.

## XSRF protection

On by default. For `POST`, `PUT`, `PATCH` and `DELETE` (anything except
`GET`/`HEAD`/`OPTIONS`) to the page's **own origin**, the client copies the
`XSRF-TOKEN` cookie into an `X-XSRF-TOKEN` header. It runs after your
interceptors, so it sees the final URL. The token is never sent to other
origins, and a header you set yourself is kept.
`withXsrfConfiguration({ cookieName, headerName })` changes the names, and
`withNoXsrfProtection()` turns it off. The server must set the cookie and
check the header.

## httpResource

```ts
userId = input.required<string>();
user = httpResource<User>(() => `/api/users/${this.userId()}`);
```

```html
@if (user.value(); as u) { {{ u.name }} } @else if (user.isLoading()) { Loading… }
```

- It is a `resource()` (signals `value`, `status`, `error`, `isLoading`;
  methods `reload`, `set`, `destroy`), plus `statusCode()` and `headers()`
  of the last response, error responses included.
- It loads again when the signals read in the request function change, and
  aborts the outdated request. Returning `undefined` makes it idle.
- The request can be a URL or `{ url, method, body, params, headers,
context, withCredentials, timeout }`.
- Options: `defaultValue`, `parse` (convert or validate the body), and
  `injector` (when not called in a field initializer).
- `httpResource.text`, `.blob` and `.arrayBuffer` load other response types.

## Server rendering

- **Pending tasks:** requests are counted, so `renderApplication()` waits
  for them.
- **Relative URLs:** on the server, relative URLs such as `/api/users`
  resolve against the absolute URL being rendered (`REQUEST_URL`). Pass an
  absolute `url` to `renderApplication()`.
- **`withHttpTransferCache(options)`:**
  - **On the server,** it stores successful `GET`/`HEAD` responses (JSON or
    text) in the page.
  - **In the browser,** while the app is first becoming stable, matching
    requests are answered from the page, each once, and `httpResource()`
    starts resolved with them.
  - **Left out by default:** requests with an `Authorization` header (unless
    `includeRequestsWithAuthHeaders`), and response headers (unless listed in
    `includeHeaders`). `filter(request)` can exclude more.

## Testing

```ts
import { HttpTestingController, provideHttpClientTesting } from '@lipi-js/http/testing';

const injector = createEnvironmentInjector(
  [provideHttpClient(), provideHttpClientTesting()],
  null,
  { isRoot: true },
);
const http = injector.get(HttpClient);
const controller = injector.get(HttpTestingController);

const users = http.get('/api/users');
const req = controller.expectOne('/api/users'); // or { method, url }, or a predicate
expect(req.request.method).toBe('GET');
req.flush([{ id: 1 }]); // or flush(body, { status: 404 }), or req.error()
expect(await users).toEqual([{ id: 1 }]);
controller.verify(); // no unanswered requests
```

Interceptors and XSRF still run; only the network is replaced. Aborted
requests are marked `cancelled` and leave the open list. The `fetch` used
by the real backend can also be replaced with the `HTTP_FETCH` token.

## Differences from Angular

- Results are Promises, not Observables. Cancel with an `AbortSignal`;
  retry and transform with interceptors or plain `async` code.
- No upload or download progress events: `fetch` has no upload progress.
  No JSONP. No `HttpClientModule`; use `provideHttpClient()`.
- XSRF headers are also added to absolute URLs on the same origin (Angular
  only adds them for relative URLs).

## Error codes

| Code        | Meaning                                                               |
| ----------- | --------------------------------------------------------------------- |
| `LIPI-H001` | `withXsrfConfiguration()` and `withNoXsrfProtection()` used together. |
| `LIPI-H101` | Testing: answering a request twice, or after it was cancelled.        |
| `LIPI-H102` | Testing: `expectOne`/`expectNone` found the wrong number of requests. |
| `LIPI-H103` | Testing: `verify()` found unanswered requests.                        |

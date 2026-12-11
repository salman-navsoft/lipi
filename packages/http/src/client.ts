/**
 * HttpClient, interceptors and providers.
 */
import {
  inject,
  InjectionToken,
  Injector,
  PendingTasks,
  runInInjectionContext,
  type Provider,
} from '@lipi-js/core';
import { FetchBackend, HttpBackend } from './backend.js';
import {
  HTTP_TRANSFER_CACHE,
  transferCacheInterceptor,
  type HttpTransferCacheOptions,
} from './transfer-cache.js';
import {
  HttpRequest,
  type HttpRequestOptions,
  type HttpResponse,
  type HttpResponseType,
} from './request.js';

/** Calls the next interceptor (or the backend). */
export type HttpHandlerFn = (request: HttpRequest) => Promise<HttpResponse>;

/**
 * Sees every request and response. Runs in an injection context, so
 * `inject()` works.
 *
 * ```ts
 * const auth: HttpInterceptorFn = (req, next) =>
 *   next(req.clone({ setHeaders: { Authorization: `Bearer ${inject(Auth).token()}` } }));
 * ```
 */
export type HttpInterceptorFn = (
  request: HttpRequest,
  next: HttpHandlerFn,
) => Promise<HttpResponse>;

/** Interceptors, outermost first. */
export const HTTP_INTERCEPTORS = new InjectionToken<readonly HttpInterceptorFn[]>(
  'HTTP_INTERCEPTORS',
);

// ---------------------------------------------------------------------------
// XSRF
// ---------------------------------------------------------------------------

/** Options for `withXsrfConfiguration()`. */
export interface XsrfOptions {
  /** Cookie to read. Default: `XSRF-TOKEN`. */
  readonly cookieName?: string;
  /** Header to send. Default: `X-XSRF-TOKEN`. */
  readonly headerName?: string;
}

const XSRF_OPTIONS = new InjectionToken<Required<XsrfOptions> | null>('XSRF_OPTIONS');

function readCookie(name: string): string | null {
  // During server rendering `document` is a server document without cookies.
  const cookies: unknown =
    typeof document === 'undefined' ? undefined : (document as { cookie?: unknown }).cookie;
  if (typeof cookies !== 'string') return null;
  for (const part of cookies.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return part.slice(eq + 1).trim();
      }
    }
  }
  return null;
}

/** True for URLs on the page's own origin (relative URLs included). */
function sameOrigin(url: string): boolean {
  if (typeof location === 'undefined') return !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(url);
  try {
    return new URL(url, location.href).origin === location.origin;
  } catch {
    return false;
  }
}

/**
 * Copies the XSRF cookie into a header on state-changing requests to the
 * page's own origin. The token never goes to other origins.
 */
const xsrfInterceptor: HttpInterceptorFn = (req, next) => {
  const options = inject(XSRF_OPTIONS, { optional: true });
  if (
    options === null ||
    req.method === 'GET' ||
    req.method === 'HEAD' ||
    req.method === 'OPTIONS' ||
    !sameOrigin(req.url) ||
    req.headers.has(options.headerName)
  ) {
    return next(req);
  }
  const token = readCookie(options.cookieName);
  return next(token === null ? req : req.clone({ setHeaders: { [options.headerName]: token } }));
};

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

/** A feature passed to `provideHttpClient()`, created by the `with...()` functions. */
export interface HttpFeature {
  readonly kind: 'interceptors' | 'xsrf' | 'no-xsrf' | 'transfer-cache';
  readonly providers: readonly Provider[];
}

/** Adds interceptors, run in the given order (the first sees the request first). */
export function withInterceptors(interceptors: readonly HttpInterceptorFn[]): HttpFeature {
  return {
    kind: 'interceptors',
    providers: interceptors.map((fn) => ({
      provide: HTTP_INTERCEPTORS,
      useValue: fn,
      multi: true,
    })),
  };
}

/** Changes the XSRF cookie and header names. */
export function withXsrfConfiguration(options: XsrfOptions): HttpFeature {
  return {
    kind: 'xsrf',
    providers: [
      {
        provide: XSRF_OPTIONS,
        useValue: {
          cookieName: options.cookieName ?? 'XSRF-TOKEN',
          headerName: options.headerName ?? 'X-XSRF-TOKEN',
        },
      },
    ],
  };
}

/**
 * With server rendering: the server puts GET/HEAD responses (JSON and text)
 * into the page, and the browser reuses them while hydrating instead of
 * requesting them again. Requests with an Authorization header are left out
 * unless `includeRequestsWithAuthHeaders` is set; response headers are left
 * out unless listed in `includeHeaders`.
 */
export function withHttpTransferCache(options: HttpTransferCacheOptions = {}): HttpFeature {
  return {
    kind: 'transfer-cache',
    providers: [{ provide: HTTP_TRANSFER_CACHE, useValue: options }],
  };
}

/** Turns off XSRF header handling. */
export function withNoXsrfProtection(): HttpFeature {
  return { kind: 'no-xsrf', providers: [{ provide: XSRF_OPTIONS, useValue: null }] };
}

/**
 * Providers for HttpClient (fetch backend, XSRF protection on by default):
 *
 * ```ts
 * bootstrapApplication(App, { providers: [provideHttpClient(withInterceptors([auth]))] });
 * ```
 */
export function provideHttpClient(...features: HttpFeature[]): Provider[] {
  if (features.some((f) => f.kind === 'xsrf') && features.some((f) => f.kind === 'no-xsrf')) {
    throw new Error(
      'LIPI-H001: withXsrfConfiguration() and withNoXsrfProtection() cannot be used together.',
    );
  }
  return [
    HttpClient,
    { provide: HttpBackend, useClass: FetchBackend },
    withXsrfConfiguration({}).providers,
    ...features.map((f) => f.providers),
  ];
}

// ---------------------------------------------------------------------------
// HttpClient
// ---------------------------------------------------------------------------

type BodyOptions<R extends HttpResponseType | undefined> = HttpRequestOptions & {
  readonly observe?: 'body';
  readonly responseType?: R;
};
type ResponseOptions<R extends HttpResponseType | undefined> = HttpRequestOptions & {
  readonly observe: 'response';
  readonly responseType?: R;
};

/** Signatures of `get`, `delete`, `head` and `options`. */
export interface HttpBodylessMethod {
  <T = unknown>(url: string, options?: BodyOptions<'json'>): Promise<T>;
  (url: string, options: BodyOptions<'text'> & { responseType: 'text' }): Promise<string>;
  (url: string, options: BodyOptions<'blob'> & { responseType: 'blob' }): Promise<Blob>;
  (
    url: string,
    options: BodyOptions<'arraybuffer'> & { responseType: 'arraybuffer' },
  ): Promise<ArrayBuffer>;
  <T = unknown>(url: string, options: ResponseOptions<'json'>): Promise<HttpResponse<T>>;
  (
    url: string,
    options: ResponseOptions<'text'> & { responseType: 'text' },
  ): Promise<HttpResponse<string>>;
  (
    url: string,
    options: ResponseOptions<'blob'> & { responseType: 'blob' },
  ): Promise<HttpResponse<Blob>>;
  (
    url: string,
    options: ResponseOptions<'arraybuffer'> & { responseType: 'arraybuffer' },
  ): Promise<HttpResponse<ArrayBuffer>>;
}

/** Signatures of `post`, `put` and `patch`. */
export interface HttpBodyMethod {
  <T = unknown>(url: string, body: unknown, options?: BodyOptions<'json'>): Promise<T>;
  (
    url: string,
    body: unknown,
    options: BodyOptions<'text'> & { responseType: 'text' },
  ): Promise<string>;
  (
    url: string,
    body: unknown,
    options: BodyOptions<'blob'> & { responseType: 'blob' },
  ): Promise<Blob>;
  (
    url: string,
    body: unknown,
    options: BodyOptions<'arraybuffer'> & { responseType: 'arraybuffer' },
  ): Promise<ArrayBuffer>;
  <T = unknown>(
    url: string,
    body: unknown,
    options: ResponseOptions<'json'>,
  ): Promise<HttpResponse<T>>;
  (
    url: string,
    body: unknown,
    options: ResponseOptions<'text'> & { responseType: 'text' },
  ): Promise<HttpResponse<string>>;
  (
    url: string,
    body: unknown,
    options: ResponseOptions<'blob'> & { responseType: 'blob' },
  ): Promise<HttpResponse<Blob>>;
  (
    url: string,
    body: unknown,
    options: ResponseOptions<'arraybuffer'> & { responseType: 'arraybuffer' },
  ): Promise<HttpResponse<ArrayBuffer>>;
}

/** Options of {@link HttpClient.request}. */
export type HttpClientRequestOptions = HttpRequestOptions & {
  readonly body?: unknown;
  readonly observe?: 'body' | 'response';
  readonly responseType?: HttpResponseType;
};

/**
 * Sends HTTP requests through the interceptors and the backend. Methods
 * return Promises: the body (default) or, with `observe: 'response'`, the
 * HttpResponse. Non-2xx responses, network errors and timeouts reject with
 * HttpErrorResponse; aborting with `signal` rejects with the signal's reason.
 */
export class HttpClient {
  private readonly backend = inject(HttpBackend);
  private readonly interceptors = inject(HTTP_INTERCEPTORS, { optional: true }) ?? [];
  private readonly injector = inject(Injector);
  private readonly pendingTasks = inject(PendingTasks);

  /** Sends a prepared request; resolves with the full response. */
  send<T = unknown>(request: HttpRequest): Promise<HttpResponse<T>> {
    // XSRF runs last, so it sees the final URL after other interceptors.
    const backend: HttpHandlerFn = (req) => this.backend.handle(req);
    const innermost: HttpHandlerFn = (req) =>
      runInInjectionContext(this.injector, () => xsrfInterceptor(req, backend));
    const interceptors = this.interceptors.reduceRight<HttpHandlerFn>(
      (next, interceptor) => (req) =>
        runInInjectionContext(this.injector, () => interceptor(req, next)),
      innermost,
    );
    // The transfer cache runs first: a transferred response skips the rest.
    const chain: HttpHandlerFn = (req) =>
      runInInjectionContext(this.injector, () => transferCacheInterceptor(req, interceptors));
    try {
      const pending = chain(request) as Promise<HttpResponse<T>>;
      // Server rendering and hydration wait for requests in flight.
      const done = this.pendingTasks.add();
      pending.then(done, done);
      return pending;
    } catch (error) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- rethrown as is
      return Promise.reject(error);
    }
  }

  /** Any method. Prefer the shortcuts below. */
  async request<T = unknown>(
    method: string,
    url: string,
    options: HttpClientRequestOptions = {},
  ): Promise<T | HttpResponse<T>> {
    const { observe, ...init } = options;
    const response = await this.send<T>(new HttpRequest(method, url, init));
    return observe === 'response' ? response : (response.body as T);
  }

  readonly get: HttpBodylessMethod = (url: string, options: HttpClientRequestOptions = {}) =>
    this.request('GET', url, options) as never;
  readonly delete: HttpBodylessMethod = (url: string, options: HttpClientRequestOptions = {}) =>
    this.request('DELETE', url, options) as never;
  readonly head: HttpBodylessMethod = (url: string, options: HttpClientRequestOptions = {}) =>
    this.request('HEAD', url, options) as never;
  readonly options: HttpBodylessMethod = (url: string, options: HttpClientRequestOptions = {}) =>
    this.request('OPTIONS', url, options) as never;
  readonly post: HttpBodyMethod = (
    url: string,
    body: unknown,
    options: HttpClientRequestOptions = {},
  ) => this.request('POST', url, { ...options, body }) as never;
  readonly put: HttpBodyMethod = (
    url: string,
    body: unknown,
    options: HttpClientRequestOptions = {},
  ) => this.request('PUT', url, { ...options, body }) as never;
  readonly patch: HttpBodyMethod = (
    url: string,
    body: unknown,
    options: HttpClientRequestOptions = {},
  ) => this.request('PATCH', url, { ...options, body }) as never;
}

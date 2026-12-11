/**
 * Requests and responses.
 */
import { HttpContext, HttpHeaders, HttpParams } from './headers.js';

/** How a response body is read: parsed JSON (the default), text, a `Blob` or an `ArrayBuffer`. */
export type HttpResponseType = 'json' | 'text' | 'blob' | 'arraybuffer';

type HeadersInput =
  HttpHeaders | Readonly<Record<string, string | number | readonly (string | number)[]>>;
type ParamsInput =
  | HttpParams
  | Readonly<
      Record<
        string,
        string | number | boolean | readonly (string | number | boolean)[] | null | undefined
      >
    >;

/** Options shared by every request. */
export interface HttpRequestOptions {
  readonly headers?: HeadersInput;
  readonly params?: ParamsInput;
  readonly context?: HttpContext;
  /** Send cookies cross-origin (`credentials: 'include'`). */
  readonly withCredentials?: boolean;
  /** Milliseconds before the request fails with a `TimeoutError` (status 0). */
  readonly timeout?: number;
  /** Aborts the request; the promise rejects with the signal's reason. */
  readonly signal?: AbortSignal;
}

/** Options for the `HttpRequest` constructor: request options plus body and response type. */
export interface HttpRequestInit<T> extends HttpRequestOptions {
  readonly body?: T | null;
  readonly responseType?: HttpResponseType;
}

/** An immutable request. Interceptors change requests with {@link HttpRequest.clone}. */
export class HttpRequest<T = unknown> {
  readonly method: string;
  readonly url: string;
  readonly body: T | null;
  readonly headers: HttpHeaders;
  readonly params: HttpParams;
  readonly context: HttpContext;
  readonly responseType: HttpResponseType;
  readonly withCredentials: boolean;
  readonly timeout: number | null;
  readonly signal: AbortSignal | null;
  /** `url` with `params` appended (before any `#fragment`). */
  readonly urlWithParams: string;

  constructor(method: string, url: string, init: HttpRequestInit<T> = {}) {
    this.method = method.toUpperCase();
    this.url = url;
    this.body = init.body ?? null;
    this.headers =
      init.headers instanceof HttpHeaders ? init.headers : new HttpHeaders(init.headers);
    this.params = init.params instanceof HttpParams ? init.params : new HttpParams(init.params);
    this.context = init.context ?? new HttpContext();
    this.responseType = init.responseType ?? 'json';
    this.withCredentials = init.withCredentials ?? false;
    this.timeout = init.timeout ?? null;
    this.signal = init.signal ?? null;
    const query = this.params.toString();
    if (query === '') {
      this.urlWithParams = url;
    } else {
      const hash = url.indexOf('#');
      const base = hash === -1 ? url : url.slice(0, hash);
      const fragment = hash === -1 ? '' : url.slice(hash);
      const sep = !base.includes('?') ? '?' : base.endsWith('?') || base.endsWith('&') ? '' : '&';
      this.urlWithParams = base + sep + query + fragment;
    }
    Object.freeze(this);
  }

  /** A copy with some fields replaced; `setHeaders`/`setParams` add to the existing ones. */
  clone<B = T>(
    update: Omit<Partial<HttpRequestInit<B>>, 'timeout' | 'signal'> & {
      /** `undefined` removes the timeout. */
      readonly timeout?: number | undefined;
      /** `undefined` removes the signal. */
      readonly signal?: AbortSignal | undefined;
      readonly method?: string;
      readonly url?: string;
      readonly setHeaders?: Readonly<Record<string, string | readonly string[]>>;
      readonly setParams?: Readonly<Record<string, string>>;
    } = {},
  ): HttpRequest<B> {
    let headers =
      update.headers instanceof HttpHeaders
        ? update.headers
        : update.headers
          ? new HttpHeaders(update.headers)
          : this.headers;
    for (const [name, value] of Object.entries(update.setHeaders ?? {}))
      headers = headers.set(name, value);
    let params =
      update.params instanceof HttpParams
        ? update.params
        : update.params
          ? new HttpParams(update.params)
          : this.params;
    for (const [name, value] of Object.entries(update.setParams ?? {}))
      params = params.set(name, value);
    const has = (key: string): boolean => Object.prototype.hasOwnProperty.call(update, key);
    const init: { -readonly [K in keyof HttpRequestInit<B>]: HttpRequestInit<B>[K] } = {
      body: has('body') ? (update.body ?? null) : (this.body as unknown as B),
      headers,
      params,
      context: update.context ?? this.context,
      responseType: update.responseType ?? this.responseType,
      withCredentials: update.withCredentials ?? this.withCredentials,
    };
    // `{ timeout: undefined }` / `{ signal: undefined }` remove them.
    const timeout = has('timeout') ? update.timeout : (this.timeout ?? undefined);
    if (timeout !== undefined) init.timeout = timeout;
    const signal = has('signal') ? update.signal : (this.signal ?? undefined);
    if (signal !== undefined) init.signal = signal;
    return new HttpRequest<B>(update.method ?? this.method, update.url ?? this.url, init);
  }

  /** The body as sent: objects become JSON, HttpParams a urlencoded string. */
  serializeBody(): BodyInit | null {
    const body: unknown = this.body;
    if (body === null || body === undefined) return null;
    if (
      typeof body === 'string' ||
      isInstance(body, 'Blob') ||
      isInstance(body, 'FormData') ||
      isInstance(body, 'URLSearchParams') ||
      isInstance(body, 'ArrayBuffer') ||
      isInstance(body, 'ReadableStream') ||
      ArrayBuffer.isView(body)
    ) {
      return body as BodyInit;
    }
    if (body instanceof HttpParams) return body.toString();
    return JSON.stringify(body);
  }

  /** The Content-Type implied by the body, or null (FormData and Blob set their own). */
  detectContentType(): string | null {
    const body: unknown = this.body;
    if (body === null || body === undefined) return null;
    if (
      isInstance(body, 'FormData') ||
      isInstance(body, 'Blob') ||
      isInstance(body, 'ReadableStream')
    ) {
      return null; // the browser sets it (multipart boundary, blob type)
    }
    if (isInstance(body, 'ArrayBuffer') || ArrayBuffer.isView(body)) return null;
    if (isInstance(body, 'URLSearchParams') || body instanceof HttpParams)
      return 'application/x-www-form-urlencoded;charset=UTF-8';
    if (typeof body === 'string') return 'text/plain';
    return 'application/json';
  }
}

/** `instanceof` for globals that may not exist in every runtime. */
function isInstance(value: unknown, global: string): boolean {
  const ctor = (globalThis as Record<string, unknown>)[global];
  return (
    typeof ctor === 'function' &&
    value instanceof (ctor as abstract new (...args: never[]) => unknown)
  );
}

interface ResponseInit<T> {
  readonly status: number;
  readonly statusText?: string;
  readonly url: string | null;
  readonly headers?: HttpHeaders;
  readonly body?: T | null;
}

/** A successful (2xx) response. */
export class HttpResponse<T = unknown> {
  readonly status: number;
  readonly statusText: string;
  readonly url: string | null;
  readonly headers: HttpHeaders;
  readonly body: T | null;
  readonly ok = true;

  constructor(init: ResponseInit<T>) {
    this.status = init.status;
    this.statusText = init.statusText ?? '';
    this.url = init.url;
    this.headers = init.headers ?? new HttpHeaders();
    this.body = init.body ?? null;
  }
}

/**
 * A failed request: a non-2xx status, a network error or a timeout (status
 * 0), or a 2xx response whose body couldn't be parsed. `error` is the parsed
 * error body, or the underlying error.
 */
export class HttpErrorResponse extends Error {
  override readonly name = 'HttpErrorResponse';
  readonly status: number;
  readonly statusText: string;
  readonly url: string | null;
  readonly headers: HttpHeaders;
  readonly error: unknown;
  readonly ok = false;

  constructor(init: {
    status: number;
    statusText?: string;
    url: string | null;
    headers?: HttpHeaders;
    error: unknown;
  }) {
    const statusText = init.statusText ?? (init.status === 0 ? 'Unknown Error' : '');
    super(
      init.status >= 200 && init.status < 300
        ? `Http failure during parsing for ${init.url ?? '(unknown url)'}`
        : `Http failure response for ${init.url ?? '(unknown url)'}: ${String(init.status)} ${statusText}`,
      { cause: init.error },
    );
    this.status = init.status;
    this.statusText = statusText;
    this.url = init.url;
    this.headers = init.headers ?? new HttpHeaders();
    this.error = init.error;
  }
}

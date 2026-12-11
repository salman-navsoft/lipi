/**
 * `httpResource()`: a signal-based resource that loads over HttpClient.
 */
import {
  inject,
  Injector,
  resource,
  runInInjectionContext,
  signal,
  type ResourceRef,
  type Signal,
} from '@lipi-js/core';
import { HttpClient } from './client.js';
import type { HttpContext, HttpHeaders } from './headers.js';
import {
  HttpErrorResponse,
  HttpRequest,
  type HttpRequestOptions,
  type HttpResponseType,
} from './request.js';
import { takeTransferredResponseIn } from './transfer-cache.js';

/** A request description for {@link httpResource}. */
export interface HttpResourceRequest extends Omit<HttpRequestOptions, 'signal'> {
  readonly url: string;
  /** Default: `GET`. */
  readonly method?: string;
  readonly body?: unknown;
  readonly context?: HttpContext;
}

/** Options for `httpResource()`. */
export interface HttpResourceOptions<T, Raw> {
  /** Value while idle, loading or after an error. */
  readonly defaultValue?: T;
  /** Converts (and validates) the response body. */
  readonly parse?: (raw: Raw) => T;
  /** Injector to get HttpClient from, when not called in an injection context. */
  readonly injector?: Injector;
}

/** A resource plus the response's status code and headers. */
export interface HttpResourceRef<T> extends ResourceRef<T> {
  /** Status of the last response (also for error responses); undefined while none. */
  readonly statusCode: Signal<number | undefined>;
  readonly headers: Signal<HttpHeaders | undefined>;
}

type RequestFn = () => string | HttpResourceRequest | undefined;

function create<T, Raw>(
  responseType: HttpResponseType,
  request: RequestFn,
  options: HttpResourceOptions<T, Raw>,
): HttpResourceRef<T | undefined> {
  const injector = options.injector ?? inject(Injector);
  const http = runInInjectionContext(injector, () => inject(HttpClient));
  const statusCode = signal<number | undefined>(undefined);
  const headers = signal<HttpHeaders | undefined>(undefined);
  const parse = options.parse;
  const toRequest = (params: HttpResourceRequest): HttpRequest => {
    const { url, method, ...init } = params;
    return new HttpRequest(method ?? 'GET', url, { ...init, responseType });
  };
  const ref = runInInjectionContext(injector, () =>
    resource<T, HttpResourceRequest>({
      params: () => {
        const r = request();
        return typeof r === 'string' ? { url: r } : r;
      },
      // Hydration: start with the response the server rendered with.
      initial: (params) => {
        const cached = takeTransferredResponseIn(injector, toRequest(params));
        if (cached === null) return undefined;
        statusCode.set(cached.status);
        headers.set(cached.headers);
        return { value: parse ? parse(cached.body as Raw) : (cached.body as T) };
      },
      loader: async ({ params, abortSignal }) => {
        const { url, method, ...init } = params;
        try {
          const response = await http.request<Raw>(method ?? 'GET', url, {
            ...init,
            responseType,
            observe: 'response',
            signal: abortSignal,
          });
          if (!abortSignal.aborted) {
            const res = response as { status: number; headers: HttpHeaders; body: Raw | null };
            statusCode.set(res.status);
            headers.set(res.headers);
            return parse ? parse(res.body as Raw) : (res.body as T);
          }
          return undefined as T;
        } catch (error) {
          if (error instanceof HttpErrorResponse && !abortSignal.aborted) {
            statusCode.set(error.status);
            headers.set(error.headers);
          }
          throw error;
        }
      },
      ...(options.defaultValue !== undefined ? { defaultValue: options.defaultValue } : {}),
    }),
  );
  return Object.assign(ref, {
    statusCode: statusCode.asReadonly(),
    headers: headers.asReadonly(),
  });
}

/**
 * Loads JSON whenever the request changes, aborting outdated requests.
 * Returning `undefined` from `request` leaves the resource idle. Call it in
 * an injection context (a field initializer), or pass `injector`.
 *
 * ```ts
 * userId = input.required<string>();
 * user = httpResource<User>(() => `/api/users/${this.userId()}`);
 * // template: @if (user.value(); as u) { {{ u.name }} }
 * ```
 */
export function httpResource<T = unknown>(
  request: RequestFn,
  options: HttpResourceOptions<T, unknown> = {},
): HttpResourceRef<T | undefined> {
  return create('json', request, options);
}

/** Loads text. */
httpResource.text = <T = string>(
  request: RequestFn,
  options: HttpResourceOptions<T, string> = {},
): HttpResourceRef<T | undefined> => create('text', request, options);

/** Loads a Blob. */
httpResource.blob = <T = Blob>(
  request: RequestFn,
  options: HttpResourceOptions<T, Blob> = {},
): HttpResourceRef<T | undefined> => create('blob', request, options);

/** Loads an ArrayBuffer. */
httpResource.arrayBuffer = <T = ArrayBuffer>(
  request: RequestFn,
  options: HttpResourceOptions<T, ArrayBuffer> = {},
): HttpResourceRef<T | undefined> => create('arraybuffer', request, options);

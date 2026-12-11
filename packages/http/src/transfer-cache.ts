/**
 * HTTP transfer cache: the server stores responses in TransferState, and the
 * browser reuses them while hydrating instead of fetching again.
 */
import {
  inject,
  Injectable,
  InjectionToken,
  makeStateKey,
  PendingTasks,
  PLATFORM,
  runInInjectionContext,
  TransferState,
  type Injector,
} from '@lipi-js/core';
import { HttpHeaders } from './headers.js';
import { HttpResponse, type HttpRequest } from './request.js';

/** Options for `withHttpTransferCache()`. */
export interface HttpTransferCacheOptions {
  /** Response headers to keep (others are not transferred). Default: none. */
  readonly includeHeaders?: readonly string[];
  /** Also cache requests with an `Authorization` header. Default: false. */
  readonly includeRequestsWithAuthHeaders?: boolean;
  /** Return false to leave a request out. */
  readonly filter?: (request: HttpRequest) => boolean;
}

/**
 * Token holding the HTTP transfer cache options; the cache is enabled when it is provided.
 * Provided by `withHttpTransferCache()`.
 */
export const HTTP_TRANSFER_CACHE = new InjectionToken<HttpTransferCacheOptions>(
  'HTTP_TRANSFER_CACHE',
);

interface CachedResponse {
  readonly b: unknown;
  readonly s: number;
  readonly t: string;
  readonly u: string | null;
  readonly h: Record<string, string[]>;
}

/** Whether the browser may still use transferred responses (until the app is first stable). */
@Injectable({ providedIn: 'root' })
export class TransferCacheWindow {
  open = true;
  constructor() {
    if (inject(PLATFORM) === 'browser') {
      void inject(PendingTasks)
        .whenStable()
        .then(() => {
          this.open = false;
        });
    }
  }
}

function cacheable(req: HttpRequest, options: HttpTransferCacheOptions): boolean {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (req.responseType !== 'json' && req.responseType !== 'text') return false;
  if (options.includeRequestsWithAuthHeaders !== true && req.headers.has('Authorization'))
    return false;
  return options.filter?.(req) ?? true;
}

function keyOf(req: HttpRequest) {
  return makeStateKey<CachedResponse>(
    `lipi-http:${req.method}:${req.responseType}:${req.urlWithParams}`,
  );
}

/**
 * Browser: the transferred response for `req` (used once), or null. Must be
 * called in an injection context.
 */
export function takeTransferredResponse(req: HttpRequest): HttpResponse | null {
  const options = inject(HTTP_TRANSFER_CACHE, { optional: true });
  if (options === null || inject(PLATFORM) !== 'browser' || !cacheable(req, options)) return null;
  if (!inject(TransferCacheWindow).open) return null;
  const state = inject(TransferState);
  const key = keyOf(req);
  const entry = state.get<CachedResponse | null>(key, null);
  if (entry === null) return null;
  state.remove(key);
  return new HttpResponse({
    status: entry.s,
    statusText: entry.t,
    url: entry.u,
    headers: new HttpHeaders(entry.h),
    body: entry.b,
  });
}

/** Same, with an explicit injector. */
export function takeTransferredResponseIn(
  injector: Injector,
  req: HttpRequest,
): HttpResponse | null {
  return runInInjectionContext(injector, () => takeTransferredResponse(req));
}

/** Server: stores successful cacheable responses. Browser: answers from the cache. */
export function transferCacheInterceptor(
  req: HttpRequest,
  next: (req: HttpRequest) => Promise<HttpResponse>,
): Promise<HttpResponse> {
  const options = inject(HTTP_TRANSFER_CACHE, { optional: true });
  if (options === null || !cacheable(req, options)) return next(req);
  if (inject(PLATFORM) === 'browser') {
    const cached = takeTransferredResponse(req);
    return cached !== null ? Promise.resolve(cached) : next(req);
  }
  const state = inject(TransferState);
  const keep = (options.includeHeaders ?? []).map((h) => h.toLowerCase());
  return next(req).then((res) => {
    const headers: Record<string, string[]> = {};
    for (const name of keep) {
      const values = res.headers.getAll(name);
      if (values !== null) headers[name] = values;
    }
    state.set(keyOf(req), {
      b: res.body,
      s: res.status,
      t: res.statusText,
      u: res.url,
      h: headers,
    });
    return res;
  });
}

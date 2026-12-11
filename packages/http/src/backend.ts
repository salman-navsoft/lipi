/**
 * Backends send requests. FetchBackend uses `fetch`; the testing backend
 * (`@lipi-js/http/testing`) records them instead.
 */
import { inject, InjectionToken, PLATFORM, REQUEST_URL } from '@lipi-js/core';
import { HttpHeaders } from './headers.js';
import { HttpErrorResponse, HttpResponse, type HttpRequest } from './request.js';

/** Sends a request and resolves with a 2xx response; rejects otherwise. */
export abstract class HttpBackend {
  abstract handle(request: HttpRequest): Promise<HttpResponse>;
}

/** The `fetch` function used by FetchBackend (override it in tests or for SSR). */
export const HTTP_FETCH = new InjectionToken<typeof fetch>('HTTP_FETCH', {
  providedIn: 'root',
  factory: () => globalThis.fetch.bind(globalThis),
});

function absolute(url: string | null): string | null {
  return url !== null && /^https?:\/\//i.test(url) ? url : null;
}

/** Prefix some servers put before JSON to defeat JSON hijacking; removed before parsing. */
const XSSI_PREFIX = /^\)\]\}',?\n/;

function parseJson(text: string): unknown {
  const cleaned = text.replace(XSSI_PREFIX, '');
  return cleaned === '' ? null : (JSON.parse(cleaned) as unknown);
}

/** The reason a request was aborted, telling timeouts apart from callers' aborts. */
class TimeoutAbort {
  readonly error: DOMException;
  constructor(ms: number) {
    this.error = new DOMException(`The request timed out after ${String(ms)} ms.`, 'TimeoutError');
  }
}

/**
 * The default `HttpBackend`, which sends requests with `fetch` (the `HTTP_FETCH` token).
 * On the server, relative URLs are resolved against the incoming request's URL.
 */
export class FetchBackend extends HttpBackend {
  private readonly fetchFn = inject(HTTP_FETCH);
  /** On the server: the absolute request URL that relative URLs resolve against. */
  private readonly base =
    inject(PLATFORM, { optional: true }) === 'server'
      ? absolute(inject(REQUEST_URL, { optional: true }))
      : null;

  async handle(req: HttpRequest): Promise<HttpResponse> {
    const url = this.base !== null ? new URL(req.urlWithParams, this.base).href : req.urlWithParams;
    const controller = new AbortController();
    const callerSignal = req.signal;
    if (callerSignal?.aborted) throw callerSignal.reason;
    const onAbort = (): void => {
      controller.abort(callerSignal?.reason);
    };
    callerSignal?.addEventListener('abort', onAbort);
    const timer =
      req.timeout === null
        ? null
        : setTimeout(() => {
            controller.abort(new TimeoutAbort(req.timeout as number));
          }, req.timeout);

    /** Turns failures of fetch or of reading the body into the right rejection. */
    const failure = (error: unknown): unknown => {
      if (controller.signal.aborted) {
        const reason: unknown = controller.signal.reason;
        if (reason instanceof TimeoutAbort) {
          return new HttpErrorResponse({ status: 0, url, error: reason.error });
        }
        return reason; // the caller's abort reason, unchanged
      }
      return new HttpErrorResponse({ status: 0, url, error });
    };

    try {
      let headers = req.headers;
      const contentType = req.detectContentType();
      if (contentType !== null && !headers.has('Content-Type'))
        headers = headers.set('Content-Type', contentType);
      if (!headers.has('Accept'))
        headers = headers.set('Accept', 'application/json, text/plain, */*');
      const init: RequestInit = {
        method: req.method,
        headers: toFetchHeaders(headers),
        body: req.serializeBody(),
        credentials: req.withCredentials ? 'include' : 'same-origin',
        signal: controller.signal,
      };
      let response: Response;
      try {
        response = await this.fetchFn(url, init);
      } catch (error) {
        throw failure(error);
      }
      const responseHeaders = new HttpHeaders(response.headers);
      const responseUrl = response.url || url;
      let raw: unknown;
      try {
        raw = await readBody(response, response.ok ? req.responseType : 'text');
      } catch (error) {
        throw failure(error);
      }
      if (!response.ok) {
        let error: unknown = raw;
        if (typeof raw === 'string') {
          try {
            error = parseJson(raw);
          } catch {
            error = raw;
          }
        }
        throw new HttpErrorResponse({
          status: response.status,
          statusText: response.statusText,
          url: responseUrl,
          headers: responseHeaders,
          error,
        });
      }
      let body = raw;
      if (req.responseType === 'json' && typeof raw === 'string') {
        try {
          body = parseJson(raw);
        } catch (error) {
          throw new HttpErrorResponse({
            status: response.status,
            statusText: response.statusText,
            url: responseUrl,
            headers: responseHeaders,
            error: { error, text: raw },
          });
        }
      }
      return new HttpResponse({
        status: response.status,
        statusText: response.statusText,
        url: responseUrl,
        headers: responseHeaders,
        body,
      });
    } finally {
      if (timer !== null) clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onAbort);
    }
  }
}

function toFetchHeaders(headers: HttpHeaders): [string, string][] {
  const out: [string, string][] = [];
  headers.forEach((name, values) => {
    out.push([name, values.join(', ')]);
  });
  return out;
}

async function readBody(response: Response, type: string): Promise<unknown> {
  switch (type) {
    case 'blob':
      return response.blob();
    case 'arraybuffer':
      return response.arrayBuffer();
    default:
      // JSON is read as text first: an empty body is null, and invalid JSON
      // becomes an HttpErrorResponse with the text.
      return response.text();
  }
}

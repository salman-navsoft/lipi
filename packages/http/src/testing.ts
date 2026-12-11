/**
 * @lipi-js/http/testing — a backend that records requests so tests can answer
 * them.
 *
 * ```ts
 * const injector = createEnvironmentInjector([provideHttpClient(), provideHttpClientTesting()], null);
 * const http = injector.get(HttpClient);
 * const controller = injector.get(HttpTestingController);
 * const pending = http.get('/api/users');
 * controller.expectOne('/api/users').flush([{ id: 1 }]);
 * expect(await pending).toEqual([{ id: 1 }]);
 * controller.verify();
 * ```
 */
import type { Provider } from '@lipi-js/core';
import { HttpBackend } from './backend.js';
import { HttpHeaders } from './headers.js';
import { HttpErrorResponse, HttpResponse, type HttpRequest } from './request.js';

type Matcher =
  | string
  | { readonly method?: string; readonly url?: string }
  | ((request: HttpRequest) => boolean);

interface ResponseOptions {
  readonly status?: number;
  readonly statusText?: string;
  readonly headers?: HttpHeaders | Readonly<Record<string, string | readonly string[]>>;
}

/** A recorded request, waiting for an answer. */
export class TestRequest {
  readonly request: HttpRequest;
  private readonly settle: (
    result: { ok: true; value: HttpResponse } | { ok: false; error: unknown },
  ) => void;
  private done = false;

  /** @internal */
  constructor(
    request: HttpRequest,
    settle: (result: { ok: true; value: HttpResponse } | { ok: false; error: unknown }) => void,
  ) {
    this.request = request;
    this.settle = settle;
  }

  /** Whether the caller aborted the request. */
  get cancelled(): boolean {
    return this.request.signal?.aborted ?? false;
  }

  /**
   * Answers with `body` (status 200 by default). A non-2xx status rejects
   * with HttpErrorResponse, as the fetch backend would.
   */
  flush(body: unknown, options: ResponseOptions = {}): void {
    this.assertOpen('flush');
    const status = options.status ?? 200;
    const headers =
      options.headers instanceof HttpHeaders ? options.headers : new HttpHeaders(options.headers);
    const init = {
      status,
      statusText: options.statusText ?? (status === 200 ? 'OK' : ''),
      url: this.request.urlWithParams,
      headers,
    };
    if (status >= 200 && status < 300) {
      this.settle({ ok: true, value: new HttpResponse({ ...init, body: this.convert(body) }) });
    } else {
      this.settle({ ok: false, error: new HttpErrorResponse({ ...init, error: body }) });
    }
  }

  /** Fails like a network error (status 0). */
  error(error: unknown = new TypeError('Failed to fetch'), options: ResponseOptions = {}): void {
    this.assertOpen('error');
    this.settle({
      ok: false,
      error: new HttpErrorResponse({
        status: options.status ?? 0,
        url: this.request.urlWithParams,
        error,
        ...(options.statusText !== undefined ? { statusText: options.statusText } : {}),
      }),
    });
  }

  private convert(body: unknown): unknown {
    switch (this.request.responseType) {
      case 'text':
        return body === null || body === undefined
          ? null
          : typeof body === 'string'
            ? body
            : JSON.stringify(body);
      default:
        return body;
    }
  }

  private assertOpen(action: string): void {
    if (this.cancelled) throw new Error(`LIPI-H101: Cannot ${action} a cancelled request.`);
    if (this.done)
      throw new Error(`LIPI-H101: Cannot ${action}: the request was already answered.`);
    this.done = true;
  }
}

function describe(matcher: Matcher): string {
  if (typeof matcher === 'string') return `URL '${matcher}'`;
  if (typeof matcher === 'function') return 'the given predicate';
  return `${matcher.method ?? 'any method'} ${matcher.url ?? 'any URL'}`;
}

function matches(matcher: Matcher, req: HttpRequest): boolean {
  if (typeof matcher === 'function') return matcher(req);
  if (typeof matcher === 'string') return req.urlWithParams === matcher || req.url === matcher;
  return (
    (matcher.method === undefined || req.method === matcher.method.toUpperCase()) &&
    (matcher.url === undefined || req.urlWithParams === matcher.url || req.url === matcher.url)
  );
}

/** Records requests; answer them with `expectOne(...).flush(...)`. */
export class HttpTestingController extends HttpBackend {
  private readonly open: TestRequest[] = [];

  handle(request: HttpRequest): Promise<HttpResponse> {
    if (request.signal?.aborted) return Promise.reject(request.signal.reason as Error);
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        const i = this.open.indexOf(test);
        if (i !== -1) this.open.splice(i, 1);
        reject(request.signal?.reason as Error);
      };
      const test = new TestRequest(request, (result) => {
        request.signal?.removeEventListener('abort', onAbort);
        const i = this.open.indexOf(test);
        if (i !== -1) this.open.splice(i, 1);
        if (result.ok) resolve(result.value);
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- an HttpErrorResponse
        else reject(result.error);
      });
      request.signal?.addEventListener('abort', onAbort, { once: true });
      this.open.push(test);
    });
  }

  /** All open requests matching. */
  match(matcher: Matcher): TestRequest[] {
    return this.open.filter((t) => matches(matcher, t.request));
  }

  /** The single open request matching; throws LIPI-H102 for zero or several. */
  expectOne(matcher: Matcher): TestRequest {
    const found = this.match(matcher);
    if (found.length !== 1) {
      throw new Error(
        `LIPI-H102: Expected one request for ${describe(matcher)}, found ${String(found.length)}.${this.openList()}`,
      );
    }
    return found[0] as TestRequest;
  }

  /** Throws LIPI-H102 if a matching request is open. */
  expectNone(matcher: Matcher): void {
    const found = this.match(matcher);
    if (found.length > 0) {
      throw new Error(
        `LIPI-H102: Expected no requests for ${describe(matcher)}, found ${String(found.length)}.`,
      );
    }
  }

  /** Throws LIPI-H103 if any request is still open. */
  verify(): void {
    if (this.open.length > 0) {
      throw new Error(
        `LIPI-H103: ${String(this.open.length)} request(s) were not answered.${this.openList()}`,
      );
    }
  }

  private openList(): string {
    if (this.open.length === 0) return '';
    return `\nOpen requests:\n${this.open.map((t) => `  ${t.request.method} ${t.request.urlWithParams}`).join('\n')}`;
  }
}

/** Replaces the fetch backend with {@link HttpTestingController}. Add after provideHttpClient(). */
export function provideHttpClientTesting(): Provider[] {
  return [HttpTestingController, { provide: HttpBackend, useExisting: HttpTestingController }];
}

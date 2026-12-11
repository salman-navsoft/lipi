// @vitest-environment jsdom
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  createEnvironmentInjector,
  effect,
  inject,
  InjectionToken,
  signal,
  type Injector,
} from '@lipi-js/core';
import {
  provideHttpClient,
  withInterceptors,
  withNoXsrfProtection,
  withXsrfConfiguration,
  HttpClient,
  type HttpFeature,
  type HttpInterceptorFn,
} from './client.js';
import { HttpContextToken } from './headers.js';
import { HttpErrorResponse, HttpResponse } from './request.js';
import { httpResource } from './resource.js';
import { HttpTestingController, provideHttpClientTesting } from './testing.js';

const injectors: Injector[] = [];
afterEach(() => {
  for (const i of injectors.splice(0)) i.destroy();
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  document.cookie = 'MY-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
});

function setup(...features: HttpFeature[]) {
  const injector = createEnvironmentInjector(
    [provideHttpClient(...features), provideHttpClientTesting()],
    null,
    { isRoot: true },
  );
  injectors.push(injector);
  return {
    injector,
    http: injector.get(HttpClient),
    controller: injector.get(HttpTestingController),
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('HttpClient', () => {
  it('sends every method and resolves with the body', async () => {
    const { http, controller } = setup();
    const results = Promise.all([
      http.get<{ id: number }>('/a', { params: { q: 1 } }),
      http.post('/b', { x: 1 }),
      http.put('/c', 'text'),
      http.patch('/d', null),
      http.delete('/e'),
      http.head('/f'),
      http.options('/g'),
      http.request('REPORT', '/h', { body: 1 }),
    ]);
    const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'REPORT'];
    controller.expectOne({ method: 'GET', url: '/a?q=1' }).flush({ id: 1 });
    for (const [i, url] of ['/b', '/c', '/d', '/e', '/f', '/g', '/h'].entries()) {
      const req = controller.expectOne(url);
      expect(req.request.method).toBe(methods[i + 1]);
      req.flush(i);
    }
    expect(await results).toEqual([{ id: 1 }, 0, 1, 2, 3, 4, 5, 6]);
    controller.verify();
  });

  it('returns the full response with observe: "response", and text with responseType', async () => {
    const { http, controller } = setup();
    const full = http.get<number[]>('/list', { observe: 'response' });
    const text = http.get('/txt', { responseType: 'text' });
    expectTypeOf(full).toEqualTypeOf<Promise<HttpResponse<number[]>>>();
    expectTypeOf(text).toEqualTypeOf<Promise<string>>();
    controller.expectOne('/list').flush([1], { headers: { 'X-Total': '1' } });
    controller.expectOne('/txt').flush({ a: 1 });
    const res = await full;
    expect([res.status, res.body, res.headers.get('x-total')]).toEqual([200, [1], '1']);
    expect(await text).toBe('{"a":1}');
  });

  it('rejects with HttpErrorResponse for error statuses and network errors', async () => {
    const { http, controller } = setup();
    const notFound = http.get('/x').catch((e: unknown) => e);
    const offline = http.get('/y').catch((e: unknown) => e);
    controller.expectOne('/x').flush({ message: 'no' }, { status: 404, statusText: 'Not Found' });
    controller.expectOne('/y').error();
    expect(await notFound).toMatchObject({ status: 404, error: { message: 'no' } });
    expect(await offline).toBeInstanceOf(HttpErrorResponse);
    expect(await offline).toMatchObject({ status: 0 });
  });

  it('aborts with a signal', async () => {
    const { http, controller } = setup();
    const ac = new AbortController();
    const pending = http.get('/slow', { signal: ac.signal });
    const req = controller.expectOne('/slow');
    ac.abort(new Error('cancelled'));
    await expect(pending).rejects.toThrow('cancelled');
    expect(req.cancelled).toBe(true);
    expect(() => {
      req.flush(1);
    }).toThrow(/LIPI-H101/);
    controller.verify(); // aborted requests are no longer open
  });
});

describe('interceptors', () => {
  it('run in order, in an injection context, and can change requests and responses', async () => {
    const PREFIX = new InjectionToken<string>('PREFIX', {
      providedIn: 'root',
      factory: () => '/api',
    });
    const log: string[] = [];
    const base: HttpInterceptorFn = (req, next) => {
      log.push('base');
      return next(req.clone({ url: inject(PREFIX) + req.url }));
    };
    const auth: HttpInterceptorFn = async (req, next) => {
      log.push('auth');
      const res = await next(req.clone({ setHeaders: { Authorization: 'Bearer t' } }));
      log.push('auth after');
      return res;
    };
    const { http, controller } = setup(withInterceptors([base, auth]));
    const pending = http.get('/me');
    const req = controller.expectOne('/api/me');
    expect(req.request.headers.get('authorization')).toBe('Bearer t');
    req.flush({ me: 1 });
    expect(await pending).toEqual({ me: 1 });
    expect(log).toEqual(['base', 'auth', 'auth after']);
  });

  it('can retry, short-circuit and read the context', async () => {
    const CACHE = new HttpContextToken(() => false);
    const retry: HttpInterceptorFn = (req, next) =>
      next(req).catch((error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 503) return next(req);
        throw error;
      });
    const cached: HttpInterceptorFn = (req, next) =>
      req.context.get(CACHE)
        ? Promise.resolve(new HttpResponse({ status: 200, url: req.url, body: 'cached' }))
        : next(req);
    const { http, controller } = setup(withInterceptors([cached, retry]));
    const pending = http.get('/flaky');
    controller.expectOne('/flaky').flush(null, { status: 503 });
    await flush();
    controller.expectOne('/flaky').flush('second try');
    expect(await pending).toBe('second try');
    const { HttpContext } = await import('./headers.js');
    expect(await http.get('/c', { context: new HttpContext().set(CACHE, true) })).toBe('cached');
    controller.expectNone('/c');
  });

  it('turn a synchronous throw into a rejection', async () => {
    const broken: HttpInterceptorFn = () => {
      throw new Error('broken interceptor');
    };
    const { http } = setup(withInterceptors([broken]));
    await expect(http.get('/x')).rejects.toThrow('broken interceptor');
  });
});

describe('XSRF protection', () => {
  it('copies the cookie into a header on same-origin state-changing requests only', () => {
    document.cookie = 'XSRF-TOKEN=abc%20123';
    const { http, controller } = setup();
    void http.post('/save', {});
    void http.get('/read');
    void http.post('https://other.example/save', {});
    void http.post(`${location.origin}/abs`, {}, { headers: { 'X-XSRF-TOKEN': 'mine' } });
    expect(controller.expectOne('/save').request.headers.get('x-xsrf-token')).toBe('abc 123');
    expect(controller.expectOne('/read').request.headers.has('x-xsrf-token')).toBe(false);
    expect(
      controller.expectOne('https://other.example/save').request.headers.has('x-xsrf-token'),
    ).toBe(false);
    expect(controller.expectOne(`${location.origin}/abs`).request.headers.get('x-xsrf-token')).toBe(
      'mine',
    );
  });

  it('sends no token where the document has no cookies (server rendering)', () => {
    const { http, controller } = setup();
    vi.stubGlobal('document', { title: 'server document' });
    try {
      void http.post('/save', {});
    } finally {
      vi.unstubAllGlobals();
    }
    expect(controller.expectOne('/save').request.headers.has('x-xsrf-token')).toBe(false);
  });

  it('can be configured or turned off', () => {
    document.cookie = 'MY-TOKEN=t1';
    document.cookie = 'XSRF-TOKEN=t2';
    const custom = setup(withXsrfConfiguration({ cookieName: 'MY-TOKEN', headerName: 'X-Mine' }));
    void custom.http.post('/a', {});
    expect(custom.controller.expectOne('/a').request.headers.get('x-mine')).toBe('t1');
    const off = setup(withNoXsrfProtection());
    void off.http.post('/b', {});
    expect(off.controller.expectOne('/b').request.headers.has('x-xsrf-token')).toBe(false);
    expect(() => provideHttpClient(withXsrfConfiguration({}), withNoXsrfProtection())).toThrow(
      /LIPI-H001/,
    );
  });
});

describe('HttpTestingController', () => {
  it('reports unexpected and unanswered requests', () => {
    const { http, controller } = setup();
    void http.get('/a');
    void http.get('/a');
    expect(() => controller.expectOne('/a')).toThrow(/LIPI-H102.*found 2[\s\S]*GET \/a/);
    expect(() => controller.expectOne('/b')).toThrow(/LIPI-H102.*found 0/);
    expect(() => {
      controller.expectNone('/a');
    }).toThrow(/LIPI-H102/);
    expect(controller.match((r) => r.method === 'GET')).toHaveLength(2);
    expect(() => {
      controller.verify();
    }).toThrow(/LIPI-H103: 2 request/);
    for (const r of controller.match('/a')) r.flush(null);
    const req = controller.match('/a');
    expect(req).toHaveLength(0);
  });
});

describe('httpResource', () => {
  it('loads when the request signal changes, aborting the previous request', async () => {
    const { injector, controller } = setup();
    const id = signal<number | undefined>(1);
    const user = httpResource<{ id: number }>(
      () => (id() === undefined ? undefined : `/users/${String(id())}`),
      {
        injector,
      },
    );
    expect(user.status()).toBe('loading');
    const first = controller.expectOne('/users/1');
    id.set(2);
    await flush();
    expect(first.cancelled).toBe(true);
    controller.expectOne('/users/2').flush({ id: 2 }, { headers: { ETag: 'v2' } });
    await flush();
    expect(user.value()).toEqual({ id: 2 });
    expect(user.status()).toBe('resolved');
    expect(user.statusCode()).toBe(200);
    expect(user.headers()?.get('etag')).toBe('v2');
    id.set(undefined);
    await flush();
    expect(user.status()).toBe('idle');
    user.destroy();
  });

  it('exposes errors with their status code, and accepts request objects and parse', async () => {
    const { injector, controller } = setup();
    const count = httpResource<number>(
      () => ({ url: '/count', method: 'POST', body: { q: 1 }, params: { v: 2 } }),
      { injector, parse: (raw) => Number((raw as { n: string }).n), defaultValue: -1 },
    );
    expect(count.value()).toBe(-1);
    const req = controller.expectOne('/count?v=2');
    expect([req.request.method, req.request.body]).toEqual(['POST', { q: 1 }]);
    req.flush({ n: '41' });
    await flush();
    expect(count.value()).toBe(41);
    count.reload();
    controller.expectOne('/count?v=2').flush({ message: 'down' }, { status: 503 });
    await flush();
    expect(count.status()).toBe('error');
    expect(count.statusCode()).toBe(503);
    expect(count.error()).toBeInstanceOf(HttpErrorResponse);
    count.destroy();
  });

  it('loads text, and must be created in an injection context', async () => {
    const { injector, controller } = setup();
    const readme = httpResource.text(() => '/README', { injector });
    controller.expectOne('/README').flush('# Hi');
    await flush();
    expect(readme.value()).toBe('# Hi');
    readme.destroy();
    expect(() => httpResource(() => '/x')).toThrow(/LIPI-DI003/);
  });

  it('is reactive in templates and effects', async () => {
    const { injector, controller } = setup();
    const r = httpResource<string>(() => '/v', { injector });
    const seen: unknown[] = [];
    const stop = effect(() => {
      seen.push(r.value());
    });
    controller.expectOne('/v').flush('ready');
    await flush();
    expect(seen).toEqual([undefined, 'ready']);
    stop.destroy();
    r.destroy();
  });
});

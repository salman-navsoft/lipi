import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEnvironmentInjector, PLATFORM, REQUEST_URL, type Injector } from '@lipi-js/core';
import { FetchBackend, HTTP_FETCH } from './backend.js';
import { HttpErrorResponse, HttpRequest } from './request.js';

const injectors: Injector[] = [];
afterEach(() => {
  for (const i of injectors.splice(0)) i.destroy();
  vi.useRealTimers();
});

/** A FetchBackend whose fetch is `impl`; records the calls. */
function backendWith(impl: (url: string, init: RequestInit) => Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return impl(url, init);
  };
  const injector = createEnvironmentInjector(
    [{ provide: HTTP_FETCH, useValue: fetchFn }, FetchBackend],
    null,
  );
  injectors.push(injector);
  return { backend: injector.get(FetchBackend), calls };
}

const respond = (body: BodyInit | null, init: ResponseInit = {}) =>
  backendWith(() => Promise.resolve(new Response(body, init)));

/** Never answers, but rejects with the signal's reason when aborted (like fetch). */
const hanging = () =>
  backendWith(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason as Error);
        });
      }),
  );

describe('FetchBackend', () => {
  it('sends method, URL with params, headers, JSON body and credentials', async () => {
    const { backend, calls } = respond('{"ok":true}', {
      status: 201,
      headers: { 'X-Id': '7' },
    });
    const res = await backend.handle(
      new HttpRequest('POST', '/api', {
        body: { a: 1 },
        params: { q: 'x' },
        headers: { 'X-Custom': ['1', '2'] },
        withCredentials: true,
      }),
    );
    expect(res).toMatchObject({ status: 201, ok: true, body: { ok: true } });
    expect(res.headers.get('x-id')).toBe('7');
    const { url, init } = calls[0] as { url: string; init: RequestInit };
    expect(url).toBe('/api?q=x');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"a":1}');
    expect(init.credentials).toBe('include');
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    expect(new Headers(init.headers).get('accept')).toBe('application/json, text/plain, */*');
    expect(new Headers(init.headers).get('x-custom')).toBe('1, 2');
  });

  it('keeps an explicit Content-Type and uses same-origin credentials by default', async () => {
    const { backend, calls } = respond('');
    await backend.handle(
      new HttpRequest('PUT', '/x', { body: 'a,b', headers: { 'Content-Type': 'text/csv' } }),
    );
    expect(new Headers(calls[0]?.init.headers).get('content-type')).toBe('text/csv');
    expect(calls[0]?.init.credentials).toBe('same-origin');
  });

  it('reads json (empty → null, XSSI prefix removed), text, blob and arraybuffer', async () => {
    const get = async (body: string, responseType: 'json' | 'text' | 'blob' | 'arraybuffer') =>
      (await respond(body).backend.handle(new HttpRequest('GET', '/', { responseType }))).body;
    expect(await get('', 'json')).toBeNull();
    expect(await get(")]}',\n[1]", 'json')).toEqual([1]);
    expect(await get('[1]', 'text')).toBe('[1]');
    expect(await ((await get('abc', 'blob')) as Blob).text()).toBe('abc');
    expect(((await get('abc', 'arraybuffer')) as ArrayBuffer).byteLength).toBe(3);
  });

  it('rejects invalid JSON in a 2xx response with the text', async () => {
    const error = await respond('not json')
      .backend.handle(new HttpRequest('GET', '/x'))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect(error).toMatchObject({ status: 200, error: { text: 'not json' } });
    expect((error as HttpErrorResponse).message).toBe('Http failure during parsing for /x');
  });

  it('rejects non-2xx statuses with the parsed (or raw) error body', async () => {
    const json = await respond('{"message":"nope"}', { status: 404, statusText: 'Not Found' })
      .backend.handle(new HttpRequest('GET', '/missing'))
      .catch((e: unknown) => e as HttpErrorResponse);
    expect(json).toMatchObject({
      name: 'HttpErrorResponse',
      status: 404,
      statusText: 'Not Found',
      ok: false,
      error: { message: 'nope' },
    });
    expect((json as HttpErrorResponse).message).toBe(
      'Http failure response for /missing: 404 Not Found',
    );
    const text = await respond('oops', { status: 500 })
      .backend.handle(new HttpRequest('GET', '/x', { responseType: 'blob' }))
      .catch((e: unknown) => e as HttpErrorResponse);
    expect(text).toMatchObject({ status: 500, error: 'oops' });
  });

  it('turns network errors into status 0', async () => {
    const failure = new TypeError('Failed to fetch');
    const { backend } = backendWith(() => Promise.reject(failure));
    const error = await backend.handle(new HttpRequest('GET', '/x')).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 0, statusText: 'Unknown Error', error: failure });
  });

  it('times out with a TimeoutError (status 0)', async () => {
    vi.useFakeTimers();
    const pending = hanging().backend.handle(new HttpRequest('GET', '/slow', { timeout: 100 }));
    const result = pending.catch((e: unknown) => e as HttpErrorResponse);
    await vi.advanceTimersByTimeAsync(100);
    const error = await result;
    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect(error.status).toBe(0);
    expect(((error as HttpErrorResponse).error as DOMException).name).toBe('TimeoutError');
  });

  it("rejects with the caller's abort reason, before or during the request", async () => {
    const controller = new AbortController();
    const pending = hanging().backend.handle(
      new HttpRequest('GET', '/x', { signal: controller.signal }),
    );
    controller.abort(new Error('user left'));
    await expect(pending).rejects.toThrow('user left');
    const { backend, calls } = respond('');
    await expect(
      backend.handle(new HttpRequest('GET', '/x', { signal: AbortSignal.abort('gone') })),
    ).rejects.toBe('gone');
    expect(calls).toHaveLength(0);
  });
});

describe('FetchBackend on the server', () => {
  it('resolves relative URLs against the absolute request URL', async () => {
    const calls: string[] = [];
    const fetchFn = (url: string) => {
      calls.push(url);
      return Promise.resolve(new Response('1'));
    };
    const make = (requestUrl: string) => {
      const injector = createEnvironmentInjector(
        [
          { provide: HTTP_FETCH, useValue: fetchFn },
          { provide: PLATFORM, useValue: 'server' },
          { provide: REQUEST_URL, useValue: requestUrl },
          FetchBackend,
        ],
        null,
      );
      injectors.push(injector);
      return injector.get(FetchBackend);
    };
    await make('https://example.test/users/1').handle(
      new HttpRequest('GET', '/api/x', { params: { q: 1 } }),
    );
    await make('https://example.test/a/b').handle(new HttpRequest('GET', 'https://cdn.test/y'));
    await make('/path-only').handle(new HttpRequest('GET', '/api/z'));
    expect(calls).toEqual(['https://example.test/api/x?q=1', 'https://cdn.test/y', '/api/z']);
  });
});

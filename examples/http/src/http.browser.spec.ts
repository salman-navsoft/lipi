import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { createEnvironmentInjector, type Injector } from '@lipi-js/core';
import { HttpClient, HttpErrorResponse, provideHttpClient } from '@lipi-js/http';
import { bootstrapApplication, type ApplicationRef } from '@lipi-js/platform-browser';
import { appProviders } from './app.config.js';
import { NotesComponent } from './notes.component.js';

/** Real fetch against the mock API served by the test server (examples/http/mock-api.ts). */
let injector: Injector;
let http: HttpClient;

beforeEach(async () => {
  await fetch('/api/reset', { method: 'POST' });
  injector = createEnvironmentInjector([provideHttpClient()], null, { isRoot: true });
  http = injector.get(HttpClient);
});

afterEach(() => {
  injector.destroy();
});

/** The rejection of a request expected to fail. */
const failure = (request: Promise<unknown>): Promise<HttpErrorResponse> =>
  request.then(
    () => {
      throw new Error('Expected the request to fail.');
    },
    (error: unknown) => error as HttpErrorResponse,
  );

interface Echo {
  method: string;
  headers: Record<string, string>;
  query: Record<string, string>;
  body: string;
}

describe('HttpClient over real fetch', () => {
  it('sends JSON bodies, params and headers', async () => {
    const echo = await http.post<Echo>(
      '/api/echo',
      { a: 1 },
      { params: { q: 'x y', tag: ['a', 'b'] }, headers: { 'X-Test': '1' } },
    );
    expect(echo.method).toBe('POST');
    expect(echo.body).toBe('{"a":1}');
    expect(echo.query).toEqual({ q: 'x y', tag: 'b' }); // fromEntries keeps the last value
    expect(echo.headers['content-type']).toBe('application/json');
    expect(echo.headers['x-test']).toBe('1');
  });

  it('round-trips the XSRF cookie into a header; writes without it are rejected', async () => {
    const rejected = await fetch('/api/notes', { method: 'POST', body: '{"text":"x"}' });
    expect(rejected.status).toBe(403);
    await http.get('/api/notes'); // sets the XSRF-TOKEN cookie
    const note = await http.post<{ id: number; text: string }>('/api/notes', { text: 'From LIPI' });
    expect(note.text).toBe('From LIPI');
    await http.delete(`/api/notes/${String(note.id)}`);
  });

  it('rejects error statuses with the parsed JSON body', async () => {
    const error = await failure(http.get('/api/fail'));
    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect(error.status).toBe(500);
    expect(error.error).toEqual({ message: 'Something broke' });
  });

  it('times out, and aborts both before the response and while the body streams', async () => {
    const timedOut = await failure(http.get('/api/slow', { params: { ms: 1000 }, timeout: 100 }));
    expect(timedOut.status).toBe(0);
    expect((timedOut.error as DOMException).name).toBe('TimeoutError');

    const early = new AbortController();
    const slow = http.get('/api/slow', { params: { ms: 1000 }, signal: early.signal });
    setTimeout(() => {
      early.abort(new Error('stop waiting'));
    }, 50);
    await expect(slow).rejects.toThrow('stop waiting');

    const late = new AbortController();
    const started = performance.now();
    const drip = http.get('/api/drip', { responseType: 'text', signal: late.signal });
    setTimeout(() => {
      late.abort(new Error('stop reading'));
    }, 200);
    await expect(drip).rejects.toThrow('stop reading');
    expect(performance.now() - started).toBeLessThan(1500); // the body takes 2 s
  });
});

describe('http example (real browser)', () => {
  let app: ApplicationRef<NotesComponent>;

  beforeEach(() => {
    document.body.innerHTML = '<app-notes></app-notes>';
    app = bootstrapApplication(NotesComponent, { providers: appProviders() });
  });

  afterEach(() => {
    app.destroy();
    document.body.innerHTML = '';
  });

  const items = () =>
    [...document.querySelectorAll('ul[aria-label="Notes"] li')].map((li) =>
      (li.firstChild?.textContent ?? '').trim(),
    );

  it('lists notes and filters them as you type', async () => {
    await expect.poll(items).toEqual(['Learn LIPI signals', 'Try httpResource']);
    await userEvent.type(page.getByRole('searchbox', { name: 'Search' }), 'http');
    await expect.poll(items).toEqual(['Try httpResource']);
    await userEvent.fill(page.getByRole('searchbox', { name: 'Search' }), 'nothing');
    await expect.element(page.getByText('No notes.')).toBeVisible();
  });

  it('adds and deletes notes (with the XSRF header and the interceptor)', async () => {
    await expect.poll(items).toHaveLength(2);
    await userEvent.fill(page.getByRole('textbox', { name: 'New note' }), 'Ship STEP 11');
    await page.getByRole('button', { name: 'Add' }).click();
    await expect.element(page.getByText('Added #3.')).toBeVisible();
    await expect.poll(items).toContain('Ship STEP 11');
    await page.getByRole('button', { name: 'Delete Ship STEP 11' }).click();
    await expect.poll(items).not.toContain('Ship STEP 11');
    const echo = await app.injector.get(HttpClient).get<Echo>('/api/echo');
    expect(echo.headers['x-client']).toBe('lipi-example');
  });

  it('shows validation, server and timeout errors', async () => {
    await expect.poll(items).toHaveLength(2);
    await page.getByRole('button', { name: 'Add' }).click();
    await expect.element(page.getByText('400: Text is required')).toBeVisible();
    await page.getByRole('button', { name: 'Failing request' }).click();
    await expect.element(page.getByText('500: Something broke')).toBeVisible();
    await page.getByRole('button', { name: 'Slow request (300 ms timeout)' }).click();
    await expect.element(page.getByText('The server took too long to answer.')).toBeVisible();
  });
});

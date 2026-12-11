import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequestHandler, requestUrl, staticFile, type RenderFn } from './handler.js';

let dir: string;
let server: Server;
let base: string;
const render = vi.fn<RenderFn>((url, document) =>
  Promise.resolve(
    url.endsWith('/boom')
      ? Promise.reject(new Error('secret stack detail'))
      : {
          html: document.replace('<!--app-->', `rendered ${url}`),
          status: url.endsWith('/missing') ? 404 : 200,
          headers: url.endsWith('/old') ? { Location: '/new' } : {},
        },
  ),
);
const onError = vi.fn();

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'lipi-ssr-'));
  mkdirSync(join(dir, 'client/assets'), { recursive: true });
  writeFileSync(join(dir, 'client/index.html'), '<body><!--app--></body>');
  writeFileSync(join(dir, 'client/assets/app-1234.js'), 'console.log(1)');
  writeFileSync(join(dir, 'client/robots.txt'), 'User-agent: *');
  writeFileSync(join(dir, 'client/.env'), 'SECRET=1');
  writeFileSync(join(dir, 'secret.txt'), 'outside');
  const handler = createRequestHandler({
    clientDir: join(dir, 'client'),
    render,
    origin: 'https://example.test',
    onError,
  });
  server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((r) =>
    server.listen(0, '127.0.0.1', () => {
      r();
    }),
  );
  const address = server.address();
  base = `http://127.0.0.1:${String(typeof address === 'object' && address ? address.port : 0)}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  rmSync(dir, { recursive: true, force: true });
});

const get = (path: string, init?: RequestInit) => fetch(base + path, init);

/** Sends `target` exactly as written (`fetch` would normalise it). */
const raw = (target: string) =>
  new Promise<string>((resolve, reject) => {
    const socket = connect(Number(new URL(base).port), '127.0.0.1', () => {
      socket.end(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`);
    });
    let data = '';
    socket.on('data', (chunk: Buffer) => (data += chunk.toString()));
    socket.on('end', () => {
      resolve(data);
    });
    socket.on('error', reject);
  });

describe('createRequestHandler', () => {
  it('serves build files, with long caching for assets', async () => {
    const js = await get('/assets/app-1234.js');
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(js.headers.get('cache-control')).toContain('immutable');
    expect(await js.text()).toBe('console.log(1)');
    expect(js.headers.get('x-content-type-options')).toBe('nosniff');
    const robots = await get('/robots.txt');
    expect(robots.headers.get('cache-control')).toBe('no-cache');
    expect((await get('/robots.txt', { method: 'HEAD' })).status).toBe(200);
  });

  it('renders pages with the configured origin (not the Host header), status and headers', async () => {
    const page = await get('/users/1?tab=a', { headers: { Host: 'evil.test' } });
    expect(page.status).toBe(200);
    expect(page.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await page.text()).toBe('<body>rendered https://example.test/users/1?tab=a</body>');
    expect((await get('/missing')).status).toBe(404);
    const moved = await get('/old', { redirect: 'manual' });
    expect(moved.headers.get('location')).toBe('/new');
    expect(await (await get('/index.html')).text()).toContain('rendered');
  });

  it('never serves files outside the build, or dotfiles', async () => {
    for (const path of [
      '/../secret.txt',
      '/%2e%2e/secret.txt',
      '/assets/..%2f..%2fsecret.txt',
      '/.env',
      '/%00x',
    ]) {
      const res = await get(path);
      expect(await res.text(), path).not.toMatch(/outside|SECRET/);
    }
    expect(staticFile(join(dir, 'client'), '/../secret.txt')).toBeNull();
    expect(staticFile(join(dir, 'client'), '/a%5c..%5c..%5csecret.txt')).toBeNull();
    expect(staticFile(join(dir, 'client'), '/%E0%A4')).toBeNull();
    expect(staticFile(join(dir, 'client'), '/robots.txt')).toBe(join(dir, 'client/robots.txt'));
  });

  it('renders only on the configured origin, whatever the request target', async () => {
    for (const target of ['http://evil.test/x', '*']) {
      const res = await raw(target);
      expect(res, target).toMatch(/^HTTP\/1\.1 400/);
      expect(res, target).not.toContain('evil.test');
    }
    for (const target of ['//evil.test/x', '/\\evil.test/x', '/.//evil.test/x', '///evil.test/x']) {
      const res = await raw(target);
      expect(res, target).toContain('rendered https://example.test/');
      expect(res, target).not.toContain('https://evil.test');
    }
    expect(requestUrl('/a?b', 'https://example.test')?.href).toBe('https://example.test/a?b');
    expect(requestUrl('/\\evil.test/', 'https://example.test')?.origin).toBe(
      'https://example.test',
    );
    expect(requestUrl('https://evil.test/', 'https://example.test')).toBeNull();
  });

  it('never serves the page shell unrendered', async () => {
    for (const target of ['/index.html', '/index.html/', '/%69ndex.html', '//index.html']) {
      const res = await raw(target);
      expect(res, target).toContain('rendered');
      expect(res, target).not.toContain('<!--app-->');
    }
  });

  it('answers errors with a plain 500 and reports them', async () => {
    const res = await get('/boom');
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('Internal Server Error');
    expect(onError).toHaveBeenCalledWith(expect.any(Error), '/boom');
    expect((await get('/x', { method: 'POST' })).status).toBe(405);
  });
});

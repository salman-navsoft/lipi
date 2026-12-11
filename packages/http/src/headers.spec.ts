import { describe, expect, it } from 'vitest';
import { HttpContext, HttpContextToken, HttpHeaders, HttpParams } from './headers.js';
import { HttpRequest } from './request.js';

describe('HttpHeaders', () => {
  it('is case-insensitive and immutable', () => {
    const a = new HttpHeaders({ 'Content-Type': 'text/plain', Accept: ['a', 'b'], 'X-Num': 1 });
    expect(a.get('content-type')).toBe('text/plain');
    expect(a.getAll('ACCEPT')).toEqual(['a', 'b']);
    expect(a.get('x-num')).toBe('1');
    expect(a.get('missing')).toBeNull();
    const b = a.set('accept', 'c').append('X-New', 'n').delete('content-type');
    expect(a.getAll('accept')).toEqual(['a', 'b']);
    expect(b.getAll('accept')).toEqual(['c']);
    expect(b.has('Content-Type')).toBe(false);
    expect(b.keys()).toEqual(['Accept', 'X-Num', 'X-New']);
    expect(b.append('x-new', 'm').delete('X-NEW', 'n').getAll('x-new')).toEqual(['m']);
  });

  it('reads fetch Headers', () => {
    const h = new HttpHeaders(new Headers({ 'X-A': '1' }));
    expect(h.get('x-a')).toBe('1');
    const seen: string[] = [];
    h.forEach((name, values) => seen.push(`${name}=${values.join()}`));
    expect(seen).toEqual(['x-a=1']);
  });
});

describe('HttpParams', () => {
  it('builds and encodes query strings, skipping null and undefined', () => {
    const p = new HttpParams({
      q: 'a b&c',
      tag: ['x', 'y'],
      page: 2,
      on: true,
      none: null,
      nil: undefined,
    });
    expect(p.toString()).toBe('q=a%20b%26c&tag=x&tag=y&page=2&on=true');
    expect(p.getAll('tag')).toEqual(['x', 'y']);
    expect(p.keys()).toEqual(['q', 'tag', 'page', 'on']);
    expect(p.set('tag', 'z').getAll('tag')).toEqual(['z']);
    expect(p.append('tag', 'z').getAll('tag')).toEqual(['x', 'y', 'z']);
    expect(p.delete('tag', 'x').getAll('tag')).toEqual(['y']);
    expect(p.delete('tag').has('tag')).toBe(false);
    expect(p.appendAll({ k: [1, 2] }).getAll('k')).toEqual(['1', '2']);
    expect(new HttpParams('a=1&b=%2F').get('b')).toBe('/');
    expect(new HttpParams({ path: '/x:y@z', $: ',' }).toString()).toBe('path=/x:y@z&$=,');
    expect(p.get('q')).toBe('a b&c');
  });
});

describe('HttpContext', () => {
  it('stores values per token with defaults', () => {
    const SKIP = new HttpContextToken(() => false);
    const ctx = new HttpContext();
    expect(ctx.get(SKIP)).toBe(false);
    expect(ctx.set(SKIP, true).get(SKIP)).toBe(true);
    expect([...ctx.keys()]).toEqual([SKIP]);
    expect(ctx.delete(SKIP).has(SKIP)).toBe(false);
  });
});

describe('HttpRequest', () => {
  it('appends params to the URL, before a fragment', () => {
    const params = { a: 1 };
    expect(new HttpRequest('get', '/x', { params }).urlWithParams).toBe('/x?a=1');
    expect(new HttpRequest('GET', '/x?b=2', { params }).urlWithParams).toBe('/x?b=2&a=1');
    expect(new HttpRequest('GET', '/x?', { params }).urlWithParams).toBe('/x?a=1');
    expect(new HttpRequest('GET', '/x#top', { params }).urlWithParams).toBe('/x?a=1#top');
    expect(new HttpRequest('GET', '/x').urlWithParams).toBe('/x');
    expect(new HttpRequest('get', '/x').method).toBe('GET');
  });

  it('clones with changes, keeping everything else', () => {
    const signal = new AbortController().signal;
    const req = new HttpRequest('POST', '/a', {
      body: { x: 1 },
      headers: { A: '1' },
      params: { p: '1' },
      timeout: 50,
      signal,
    });
    const copy = req.clone({ setHeaders: { B: '2' }, setParams: { q: '2' }, url: '/b' });
    expect(copy.url).toBe('/b');
    expect(copy.urlWithParams).toBe('/b?p=1&q=2');
    expect(copy.headers.get('a')).toBe('1');
    expect(copy.headers.get('b')).toBe('2');
    expect(copy.body).toEqual({ x: 1 });
    expect([copy.timeout, copy.signal]).toEqual([50, signal]);
    const cleared = req.clone({ body: null, timeout: undefined, signal: undefined });
    expect([cleared.body, cleared.timeout, cleared.signal]).toEqual([null, null, null]);
    expect(Object.isFrozen(req)).toBe(true);
  });

  it('serializes bodies and detects their content type', () => {
    const cases: [unknown, unknown, string | null][] = [
      [{ a: 1 }, '{"a":1}', 'application/json'],
      [[1], '[1]', 'application/json'],
      [42, '42', 'application/json'],
      ['text', 'text', 'text/plain'],
      [new HttpParams({ a: 'b c' }), 'a=b%20c', 'application/x-www-form-urlencoded;charset=UTF-8'],
      [null, null, null],
    ];
    for (const [body, serialized, type] of cases) {
      const req = new HttpRequest('POST', '/', { body });
      expect(req.serializeBody()).toEqual(serialized);
      expect(req.detectContentType()).toBe(type);
    }
    const form = new FormData();
    expect(new HttpRequest('POST', '/', { body: form }).serializeBody()).toBe(form);
    expect(new HttpRequest('POST', '/', { body: form }).detectContentType()).toBeNull();
    const blob = new Blob(['x']);
    expect(new HttpRequest('POST', '/', { body: blob }).detectContentType()).toBeNull();
    const search = new URLSearchParams('a=1');
    expect(new HttpRequest('POST', '/', { body: search }).serializeBody()).toBe(search);
  });
});

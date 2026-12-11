import { describe, expect, it } from 'vitest';
import {
  containsTree,
  EXACT_MATCH,
  normalizeQueryParams,
  parseUrl,
  serializeUrl,
  SUBSET_MATCH,
  UrlTree,
} from './url.js';

describe('parseUrl / serializeUrl', () => {
  it('splits path, query and fragment', () => {
    const t = parseUrl('/users/42?tab=info&x=1#top');
    expect(t.segments).toEqual(['users', '42']);
    expect(t.queryParams).toEqual({ tab: 'info', x: '1' });
    expect(t.fragment).toBe('top');
    expect(serializeUrl(t)).toBe('/users/42?tab=info&x=1#top');
    expect(String(t)).toBe('/users/42?tab=info&x=1#top');
  });

  it('collects repeated query keys into arrays and decodes + as space', () => {
    const t = parseUrl('/?tag=a&tag=b&q=hello+world');
    expect(t.queryParams).toEqual({ tag: ['a', 'b'], q: 'hello world' });
    expect(serializeUrl(t)).toBe('/?tag=a&tag=b&q=hello%20world');
  });

  it('decodes segments and escapes them again (a "/" inside a segment stays one segment)', () => {
    const t = parseUrl('/files/a%2Fb/%E0%A4%B2%E0%A4%BF%E0%A4%AA%E0%A4%BF');
    expect(t.segments).toEqual(['files', 'a/b', 'लिपि']);
    expect(serializeUrl(t)).toBe('/files/a%2Fb/%E0%A4%B2%E0%A4%BF%E0%A4%AA%E0%A4%BF');
    expect(serializeUrl(new UrlTree(['a b', 'x@y:z,$', 'k=v;w']))).toBe('/a%20b/x@y:z,$/k=v;w');
  });

  it('keeps malformed escapes as written', () => {
    expect(parseUrl('/bad%E0%A4').segments).toEqual(['bad%E0%A4']);
  });

  it('never produces protocol-relative or dot-segment URLs', () => {
    expect(serializeUrl(parseUrl('//evil.test/x'))).toBe('/evil.test/x');
    expect(serializeUrl(parseUrl('https://evil.test/x'))).toBe('/https:/evil.test/x');
    expect(serializeUrl(new UrlTree(['', 'evil.test']))).toBe('/evil.test');
    expect(serializeUrl(new UrlTree(['..', '.', 'a']))).toBe('/%2E%2E/%2E/a');
  });

  it('treats an empty path as the root', () => {
    expect(serializeUrl(parseUrl(''))).toBe('/');
    expect(serializeUrl(parseUrl('?a=1'))).toBe('/?a=1');
    expect(parseUrl('/#').fragment).toBe('');
  });

  it('escapes & = + # in query keys, values and fragments', () => {
    const t = new UrlTree([], { 'a&b': 'c=d+e', path: '/x?y' }, 'f#g h');
    expect(serializeUrl(t)).toBe('/?a%26b=c%3Dd%2Be&path=/x%3Fy#f%23g%20h');
    expect(parseUrl(serializeUrl(t))).toEqual(t);
  });

  it('freezes trees', () => {
    const t = parseUrl('/a?b=1');
    expect(Object.isFrozen(t)).toBe(true);
    expect(Object.isFrozen(t.segments)).toBe(true);
    expect(Object.isFrozen(t.queryParams)).toBe(true);
  });
});

describe('normalizeQueryParams', () => {
  it('stringifies values and drops null/undefined', () => {
    expect(
      normalizeQueryParams({
        a: 1,
        b: true,
        c: null,
        d: undefined,
        e: ['x', 2, null],
        f: new Date(Date.UTC(2026, 0, 2)),
        g: { k: 1 },
      }),
    ).toEqual({ a: '1', b: 'true', e: ['x', '2'], f: '2026-01-02T00:00:00.000Z', g: '{"k":1}' });
  });
});

describe('containsTree', () => {
  const current = parseUrl('/users/42?tab=info&x=1#top');
  it('matches exact paths and queries', () => {
    expect(containsTree(current, parseUrl('/users/42?x=1&tab=info'), EXACT_MATCH)).toBe(true);
    expect(containsTree(current, parseUrl('/users/42'), EXACT_MATCH)).toBe(false);
    expect(containsTree(current, parseUrl('/users'), EXACT_MATCH)).toBe(false);
  });
  it('matches path prefixes and query subsets', () => {
    expect(containsTree(current, parseUrl('/users'), SUBSET_MATCH)).toBe(true);
    expect(containsTree(current, parseUrl('/'), SUBSET_MATCH)).toBe(true);
    expect(containsTree(current, parseUrl('/users?tab=info'), SUBSET_MATCH)).toBe(true);
    expect(containsTree(current, parseUrl('/users?tab=other'), SUBSET_MATCH)).toBe(false);
    expect(containsTree(current, parseUrl('/use'), SUBSET_MATCH)).toBe(false);
    expect(containsTree(current, parseUrl('/users/42/edit'), SUBSET_MATCH)).toBe(false);
  });
  it('compares fragments only when asked', () => {
    const opts = { paths: 'exact', queryParams: 'ignored', fragment: 'exact' } as const;
    expect(containsTree(current, parseUrl('/users/42#top'), opts)).toBe(true);
    expect(containsTree(current, parseUrl('/users/42#other'), opts)).toBe(false);
  });
});

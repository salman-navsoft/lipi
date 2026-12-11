/**
 * URLs as the router sees them: path segments, query parameters and a
 * fragment. Matrix parameters, named outlets and `(aux:...)` URLs are not
 * supported.
 */

/** Route parameters (`:id`), always strings. */
export type Params = Readonly<Record<string, string>>;
/** Query parameters; a repeated key becomes an array. */
export type QueryParams = Readonly<Record<string, string | readonly string[]>>;

/** A parsed URL. Immutable; create with `router.parseUrl` or `router.createUrlTree`. */
export class UrlTree {
  /** Decoded, non-empty path segments, e.g. `['users', '42']` for `/users/42`. */
  readonly segments: readonly string[];
  readonly queryParams: QueryParams;
  /** Decoded fragment without `#`, or null when the URL has none. */
  readonly fragment: string | null;

  constructor(
    segments: readonly string[] = [],
    queryParams: QueryParams = {},
    fragment: string | null = null,
  ) {
    // Empty segments are dropped, as in parseUrl: a tree can't serialize to `//host`.
    this.segments = Object.freeze(segments.filter((s) => s !== ''));
    this.queryParams = Object.freeze({ ...queryParams });
    this.fragment = fragment;
    Object.freeze(this);
  }

  /** The URL as a string, e.g. `/users/42?tab=info#top`. */
  toString(): string {
    return serializeUrl(this);
  }
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    // Malformed escapes (e.g. `%E0%A4`) are kept as written.
    return value;
  }
}

/**
 * Parses a URL path such as `/users/42?tab=info#top`. Empty segments are
 * dropped (`//a///b` is `/a/b`), so a parsed URL never serializes to a
 * protocol-relative `//host` URL. A scheme or host in the input is not
 * interpreted: `https://x.test/a` is the path `/https:/x.test/a`.
 */
export function parseUrl(url: string): UrlTree {
  let rest = url;
  let fragment: string | null = null;
  const hash = rest.indexOf('#');
  if (hash !== -1) {
    fragment = decode(rest.slice(hash + 1));
    rest = rest.slice(0, hash);
  }
  let query = '';
  const q = rest.indexOf('?');
  if (q !== -1) {
    query = rest.slice(q + 1);
    rest = rest.slice(0, q);
  }
  const segments = rest
    .split('/')
    .filter((s) => s !== '')
    .map(decode);
  const queryParams: Record<string, string | string[]> = {};
  for (const [key, value] of new URLSearchParams(query)) {
    const existing = queryParams[key];
    if (existing === undefined) queryParams[key] = value;
    else if (Array.isArray(existing)) existing.push(value);
    else queryParams[key] = [existing, value];
  }
  return new UrlTree(segments, queryParams, fragment);
}

/** Characters that are valid unescaped in a path segment, query or fragment. */
function restore(encoded: string): string {
  return encoded
    .replace(/%40/g, '@')
    .replace(/%3A/gi, ':')
    .replace(/%24/g, '$')
    .replace(/%2C/gi, ',');
}

function encodeSegment(segment: string): string {
  // `.` and `..` would be resolved away by the browser.
  if (segment === '.') return '%2E';
  if (segment === '..') return '%2E%2E';
  return restore(encodeURIComponent(segment)).replace(/%3B/gi, ';').replace(/%3D/gi, '=');
}

function encodeQueryPart(value: string): string {
  return restore(encodeURIComponent(value)).replace(/%2F/gi, '/');
}

/** Serializes a tree to `/a/b?x=1#f`. Segments containing `/` are escaped. */
export function serializeUrl(tree: UrlTree): string {
  let out = '/' + tree.segments.map(encodeSegment).join('/');
  const query: string[] = [];
  for (const [key, value] of Object.entries(tree.queryParams)) {
    const values: readonly string[] = typeof value === 'string' ? [value] : value;
    for (const v of values) query.push(`${encodeQueryPart(key)}=${encodeQueryPart(v)}`);
  }
  if (query.length > 0) out += '?' + query.join('&');
  if (tree.fragment !== null) out += '#' + encodeQueryPart(tree.fragment).replace(/%3F/gi, '?');
  return out;
}

/** `JSON.stringify` returns undefined for functions and symbols. */
const stringifyJson = JSON.stringify as (value: unknown) => string | undefined;

function paramString(value: unknown): string {
  switch (typeof value) {
    case 'string':
      return value;
    case 'number':
    case 'boolean':
    case 'bigint':
      return String(value);
    default:
      if (value instanceof Date) return value.toISOString();
      // Objects become JSON; functions and symbols become ''.
      return stringifyJson(value) ?? '';
  }
}

/** Turns user-supplied query parameter values into strings; null/undefined remove the key. */
export function normalizeQueryParams(params: Readonly<Record<string, unknown>>): QueryParams {
  const out: Record<string, string | readonly string[]> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined) continue;
    out[key] = Array.isArray(value)
      ? value.filter((v) => v !== null && v !== undefined).map(paramString)
      : paramString(value);
  }
  return out;
}

export function arrayEqual(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
}

export function shallowEqual(
  a: Readonly<Record<string, unknown>>,
  b: Readonly<Record<string, unknown>>,
): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.prototype.hasOwnProperty.call(b, k) && Object.is(a[k], b[k]))
  );
}

function sameQueryValue(a: string | readonly string[], b: string | readonly string[]): boolean {
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  return arrayEqual(a, b);
}

export function queryParamsEqual(a: QueryParams, b: QueryParams): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => {
      const bv = b[k];
      const av = a[k];
      return av !== undefined && bv !== undefined && sameQueryValue(av, bv);
    })
  );
}

/** How {@link containsTree} compares two URLs. */
export interface IsActiveMatchOptions {
  /** `exact`: same path; `subset`: the link's path is a prefix of the current one. */
  readonly paths: 'exact' | 'subset';
  /** `subset`: every query parameter of the link is present with the same value. */
  readonly queryParams: 'exact' | 'subset' | 'ignored';
  readonly fragment: 'exact' | 'ignored';
}

export const EXACT_MATCH: IsActiveMatchOptions = {
  paths: 'exact',
  queryParams: 'exact',
  fragment: 'ignored',
};
export const SUBSET_MATCH: IsActiveMatchOptions = {
  paths: 'subset',
  queryParams: 'subset',
  fragment: 'ignored',
};

/** Whether `current` matches `link` under `options`. */
export function containsTree(
  current: UrlTree,
  link: UrlTree,
  options: IsActiveMatchOptions,
): boolean {
  const paths =
    options.paths === 'exact'
      ? arrayEqual(current.segments, link.segments)
      : link.segments.length <= current.segments.length &&
        link.segments.every((s, i) => s === current.segments[i]);
  if (!paths) return false;
  if (options.queryParams === 'exact' && !queryParamsEqual(current.queryParams, link.queryParams))
    return false;
  if (options.queryParams === 'subset') {
    for (const [key, value] of Object.entries(link.queryParams)) {
      const actual = current.queryParams[key];
      if (actual === undefined || !sameQueryValue(actual, value)) return false;
    }
  }
  return options.fragment === 'ignored' || current.fragment === link.fragment;
}

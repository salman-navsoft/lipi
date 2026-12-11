/**
 * Immutable request/response value types: headers, URL parameters and the
 * per-request context.
 */

type HeaderInit =
  HttpHeaders | Readonly<Record<string, string | number | readonly (string | number)[]>>;

/** Case-insensitive, immutable headers. Every "change" returns a new instance. */
export class HttpHeaders {
  /** Lower-cased name → values. */
  private readonly map: ReadonlyMap<string, readonly string[]>;
  /** Lower-cased name → name as first given. */
  private readonly names: ReadonlyMap<string, string>;

  constructor(init?: HeaderInit | Headers | null) {
    const map = new Map<string, string[]>();
    const names = new Map<string, string>();
    const add = (name: string, value: string): void => {
      const key = name.toLowerCase();
      if (!names.has(key)) names.set(key, name);
      const list = map.get(key);
      if (list) list.push(value);
      else map.set(key, [value]);
    };
    if (init instanceof HttpHeaders) {
      for (const name of init.keys()) for (const v of init.getAll(name) ?? []) add(name, v);
    } else if (typeof Headers !== 'undefined' && init instanceof Headers) {
      init.forEach((value, name) => {
        add(name, value);
      });
    } else if (init) {
      for (const [name, value] of Object.entries(init as Record<string, unknown>)) {
        const values = Array.isArray(value) ? (value as unknown[]) : [value];
        for (const v of values) add(name, String(v));
      }
    }
    this.map = map;
    this.names = names;
  }

  has(name: string): boolean {
    return this.map.has(name.toLowerCase());
  }

  /** The first value, or null. */
  get(name: string): string | null {
    return this.map.get(name.toLowerCase())?.[0] ?? null;
  }

  getAll(name: string): string[] | null {
    const values = this.map.get(name.toLowerCase());
    return values ? [...values] : null;
  }

  /** Header names, as first given. */
  keys(): string[] {
    return [...this.names.values()];
  }

  /** Replaces the header's values. */
  set(name: string, value: string | readonly string[]): HttpHeaders {
    return this.edit(name, typeof value === 'string' ? [value] : [...value], 'set');
  }

  /** Adds a value. */
  append(name: string, value: string | readonly string[]): HttpHeaders {
    return this.edit(name, typeof value === 'string' ? [value] : [...value], 'append');
  }

  /** Removes the header, or only the given value. */
  delete(name: string, value?: string): HttpHeaders {
    return this.edit(name, value === undefined ? [] : [value], 'delete');
  }

  /** Calls `fn` with each name (as first given) and its values. */
  forEach(fn: (name: string, values: string[]) => void): void {
    for (const [key, name] of this.names) fn(name, [...(this.map.get(key) ?? [])]);
  }

  private edit(name: string, values: string[], op: 'set' | 'append' | 'delete'): HttpHeaders {
    const next = new HttpHeaders(this);
    const map = next.map as Map<string, string[]>;
    const names = next.names as Map<string, string>;
    const key = name.toLowerCase();
    if (op === 'delete') {
      const remaining =
        values.length === 0 ? [] : (map.get(key) ?? []).filter((v) => !values.includes(v));
      if (remaining.length === 0) {
        map.delete(key);
        names.delete(key);
      } else {
        map.set(key, remaining);
      }
      return next;
    }
    if (!names.has(key)) names.set(key, name);
    map.set(key, op === 'set' ? values : [...(map.get(key) ?? []), ...values]);
    return next;
  }
}

type ParamValue = string | number | boolean;
type ParamsInit = Readonly<Record<string, ParamValue | readonly ParamValue[] | null | undefined>>;

/** Encodes like `encodeURIComponent`, keeping characters that are safe in a query. */
function encodeQuery(value: string): string {
  return encodeURIComponent(value)
    .replace(/%40/g, '@')
    .replace(/%3A/gi, ':')
    .replace(/%24/g, '$')
    .replace(/%2C/gi, ',')
    .replace(/%2F/gi, '/');
}

/** Immutable URL query parameters. `null`/`undefined` values are left out. */
export class HttpParams {
  private readonly entries: readonly (readonly [string, string])[];

  /**
   * From an object (`{ page: 2, tag: ['a', 'b'] }`), a query string
   * (`'page=2&tag=a'`), `[name, value]` pairs, or other params.
   */
  constructor(
    init?: ParamsInit | string | HttpParams | readonly (readonly [string, string])[] | null,
  ) {
    if (init instanceof HttpParams) {
      this.entries = init.entries;
    } else if (Array.isArray(init)) {
      this.entries = (init as readonly (readonly [string, string])[]).map(
        ([k, v]) => [k, v] as const,
      );
    } else if (typeof init === 'string') {
      this.entries = [...new URLSearchParams(init)];
    } else {
      const entries: [string, string][] = [];
      for (const [key, value] of Object.entries(init ?? {})) {
        if (value === null || value === undefined) continue;
        const values = Array.isArray(value)
          ? (value as readonly ParamValue[])
          : [value as ParamValue];
        for (const v of values) entries.push([key, String(v)]);
      }
      this.entries = entries;
    }
  }

  private static of(entries: (readonly [string, string])[]): HttpParams {
    return new HttpParams(entries);
  }

  has(name: string): boolean {
    return this.entries.some(([k]) => k === name);
  }

  get(name: string): string | null {
    return this.entries.find(([k]) => k === name)?.[1] ?? null;
  }

  getAll(name: string): string[] | null {
    const values = this.entries.filter(([k]) => k === name).map(([, v]) => v);
    return values.length > 0 ? values : null;
  }

  keys(): string[] {
    return [...new Set(this.entries.map(([k]) => k))];
  }

  set(name: string, value: ParamValue): HttpParams {
    return HttpParams.of([...this.entries.filter(([k]) => k !== name), [name, String(value)]]);
  }

  append(name: string, value: ParamValue): HttpParams {
    return HttpParams.of([...this.entries, [name, String(value)]]);
  }

  /** Adds each value; arrays add several. */
  appendAll(params: ParamsInit): HttpParams {
    return HttpParams.of([...this.entries, ...new HttpParams(params).entries]);
  }

  /** Removes the parameter, or only the given value. */
  delete(name: string, value?: ParamValue): HttpParams {
    return HttpParams.of(
      this.entries.filter(([k, v]) => k !== name || (value !== undefined && v !== String(value))),
    );
  }

  /** `a=1&b=x%20y`. */
  toString(): string {
    return this.entries.map(([k, v]) => `${encodeQuery(k)}=${encodeQuery(v)}`).join('&');
  }
}

/** A typed key for {@link HttpContext}, with a default value. */
export class HttpContextToken<T> {
  readonly defaultValue: () => T;
  constructor(defaultValue: () => T) {
    this.defaultValue = defaultValue;
  }
}

/**
 * Per-request values for interceptors (not sent to the server), e.g. a flag
 * to skip authentication. Mutable, like Angular's.
 */
export class HttpContext {
  private readonly values = new Map<HttpContextToken<unknown>, unknown>();

  set<T>(token: HttpContextToken<T>, value: T): this {
    this.values.set(token, value);
    return this;
  }

  get<T>(token: HttpContextToken<T>): T {
    if (!this.values.has(token)) this.values.set(token, token.defaultValue());
    return this.values.get(token) as T;
  }

  has(token: HttpContextToken<unknown>): boolean {
    return this.values.has(token);
  }

  delete(token: HttpContextToken<unknown>): this {
    this.values.delete(token);
    return this;
  }

  keys(): IterableIterator<HttpContextToken<unknown>> {
    return this.values.keys();
  }
}

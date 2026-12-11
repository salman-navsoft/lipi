/**
 * Where the router reads and writes the URL.
 */

/** URL storage used by the router. All URLs are app URLs such as `/users/1?x=2#top`. */
export abstract class RouterHistory {
  /** The current app URL. */
  abstract path(): string;
  /** The `state` stored with the current entry. */
  abstract state(): unknown;
  /** Adds an entry. */
  abstract push(url: string, state: unknown): void;
  /** Replaces the current entry. */
  abstract replace(url: string, state: unknown): void;
  /** Calls `listener` when the user goes back or forward. Returns an unsubscribe function. */
  abstract listen(listener: (url: string, state: unknown) => void): () => void;
  /** The `href` for a link to `url` (adds the base path or `#`). */
  abstract href(url: string): string;
}

/**
 * The History API with real paths (`/users/1`). Honors `<base href>`: with
 * `<base href="/app/">`, the app URL `/users` is shown as `/app/users`.
 * The server must serve the app for every route path.
 */
export class BrowserHistory extends RouterHistory {
  private readonly base: string;

  constructor() {
    super();
    const hasBase = document.querySelector('base[href]') !== null;
    this.base = hasBase ? new URL(document.baseURI).pathname.replace(/\/+$/, '') : '';
  }

  path(): string {
    let path = location.pathname;
    if (this.base !== '' && (path === this.base || path.startsWith(this.base + '/'))) {
      path = path.slice(this.base.length);
    }
    return (path === '' ? '/' : path) + location.search + location.hash;
  }

  state(): unknown {
    return history.state as unknown;
  }

  push(url: string, state: unknown): void {
    history.pushState(state ?? null, '', this.href(url));
  }

  replace(url: string, state: unknown): void {
    history.replaceState(state ?? null, '', this.href(url));
  }

  listen(listener: (url: string, state: unknown) => void): () => void {
    const onPop = (event: PopStateEvent): void => {
      listener(this.path(), event.state);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
    };
  }

  href(url: string): string {
    return this.base + url;
  }
}

/**
 * URLs in the hash (`/index.html#/users/1`). Works without server
 * configuration, e.g. on static file hosting.
 */
export class HashHistory extends RouterHistory {
  path(): string {
    const hash = location.hash;
    return hash.length > 1 ? hash.slice(1) : '/';
  }

  state(): unknown {
    return history.state as unknown;
  }

  push(url: string, state: unknown): void {
    history.pushState(state ?? null, '', this.href(url));
  }

  replace(url: string, state: unknown): void {
    history.replaceState(state ?? null, '', this.href(url));
  }

  listen(listener: (url: string, state: unknown) => void): () => void {
    const onPop = (): void => {
      listener(this.path(), history.state);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
    };
  }

  href(url: string): string {
    return location.pathname + location.search + '#' + url;
  }
}

/**
 * In-memory history for tests and non-browser environments. `back()`,
 * `forward()` and `go()` notify listeners synchronously.
 */
export class MemoryHistory extends RouterHistory {
  private entries: { url: string; state: unknown }[];
  private index = 0;
  private readonly listeners = new Set<(url: string, state: unknown) => void>();

  constructor(initialUrl = '/') {
    super();
    this.entries = [{ url: initialUrl, state: null }];
  }

  /** Number of entries. */
  get length(): number {
    return this.entries.length;
  }

  path(): string {
    return (this.entries[this.index] as { url: string }).url;
  }

  state(): unknown {
    return (this.entries[this.index] as { state: unknown }).state;
  }

  push(url: string, state: unknown): void {
    this.entries = this.entries.slice(0, this.index + 1);
    this.entries.push({ url, state: state ?? null });
    this.index++;
  }

  replace(url: string, state: unknown): void {
    this.entries[this.index] = { url, state: state ?? null };
  }

  listen(listener: (url: string, state: unknown) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  href(url: string): string {
    return url;
  }

  back(): void {
    this.go(-1);
  }

  forward(): void {
    this.go(1);
  }

  go(delta: number): void {
    const next = this.index + delta;
    if (delta === 0 || next < 0 || next >= this.entries.length) return;
    this.index = next;
    for (const listener of [...this.listeners]) listener(this.path(), this.state());
  }
}

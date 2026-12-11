/**
 * State transferred from the server-rendered page to the browser.
 */
import { Injectable, inject } from '@lipi-js/di';
import { PLATFORM } from './platform.js';

/** A typed key for {@link TransferState}. */
export interface StateKey<T> {
  readonly key: string;
  /** Type carrier only. */
  readonly __type?: T;
}

/** Creates a typed `StateKey` for reading and writing a `TransferState` value. */
export function makeStateKey<T>(key: string): StateKey<T> {
  return { key };
}

/** Id of the script element that carries transferred state. */
export const TRANSFER_STATE_ID = 'lipi-state';

/**
 * Values the server passes to the browser (serialized into the page as
 * JSON). On the server, set values while rendering; in the browser, read
 * them during the first render.
 */
@Injectable({ providedIn: 'root' })
export class TransferState {
  private readonly store: Map<string, unknown>;

  constructor() {
    this.store = new Map(
      Object.entries(
        inject(PLATFORM) === 'browser' && typeof document !== 'undefined' ? readScript() : {},
      ),
    );
  }

  get<T>(key: StateKey<T>, defaultValue: T): T {
    return this.store.has(key.key) ? (this.store.get(key.key) as T) : defaultValue;
  }

  set<T>(key: StateKey<T>, value: T): void {
    this.store.set(key.key, value);
  }

  hasKey(key: StateKey<unknown>): boolean {
    return this.store.has(key.key);
  }

  remove(key: StateKey<unknown>): void {
    this.store.delete(key.key);
  }

  get isEmpty(): boolean {
    return this.store.size === 0;
  }

  /** JSON safe to put inside `<script>` (no `</script>`, `<!--`, or line separators). */
  toJson(): string {
    return escapeForScript(JSON.stringify(Object.fromEntries(this.store)));
  }
}

export function escapeForScript(json: string): string {
  return json
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function readScript(): Record<string, unknown> {
  const script = document.getElementById(TRANSFER_STATE_ID);
  if (script === null) return {};
  try {
    const value: unknown = JSON.parse(script.textContent);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

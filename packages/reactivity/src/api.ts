import type { ReactiveNode } from './graph.js';

/** Brand that marks a function as a LIPI signal and points at its graph node. */
export const SIGNAL: unique symbol = Symbol('lipi.signal');

/** A readable reactive value. Calling it returns the current value and tracks it. */
export interface Signal<T> {
  (): T;
  /** @internal */
  readonly [SIGNAL]: ReactiveNode;
}

/** A signal whose value can be changed. */
export interface WritableSignal<T> extends Signal<T> {
  /** Sets a new value. Consumers are notified only if it differs (see `equal`). */
  set(value: T): void;
  /** Sets a new value computed from the current one. */
  update(updateFn: (value: T) => T): void;
  /** Returns a read-only view of this signal. */
  asReadonly(): Signal<T>;
}

/** Equality function deciding whether a new value counts as a change. */
export type ValueEqualityFn<T> = (a: T, b: T) => boolean;

/** Options for `signal()`. */
export interface CreateSignalOptions<T> {
  /** Defaults to `Object.is`. */
  equal?: ValueEqualityFn<T>;
  /** Name shown in error messages and developer tools. */
  debugName?: string;
}

/** Options for `computed()`. */
export interface CreateComputedOptions<T> {
  /** Defaults to `Object.is`. Equal results do not notify downstream consumers. */
  equal?: ValueEqualityFn<T>;
  /** Name shown in error messages and developer tools. */
  debugName?: string;
}

/** Returns true if `value` is a LIPI signal (writable or read-only). */
export function isSignal(value: unknown): value is Signal<unknown> {
  return typeof value === 'function' && SIGNAL in value;
}

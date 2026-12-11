import type { Signal } from './api.js';
import { computed } from './computed.js';
import { effect } from './effect.js';
import { addCleanup, getActiveOwner } from './owner.js';
import { batch } from './scheduler.js';
import { signal } from './signal.js';
import { untracked } from './untracked.js';

/**
 * Lifecycle state of a {@link resource}.
 * - `idle`: `params` returned `undefined`; no load is in progress.
 * - `loading`: loading because `params` changed (or the first load).
 * - `reloading`: loading because `reload()` was called; the previous value is kept.
 * - `resolved`: the last load succeeded.
 * - `error`: the last load (or `params`) threw.
 * - `local`: the value was set locally with `set()`/`update()`.
 */
export type ResourceStatus = 'idle' | 'loading' | 'reloading' | 'resolved' | 'error' | 'local';

/** The argument passed to a resource's `loader`. */
export interface ResourceLoaderParams<P> {
  /** The current value returned by `params`. */
  params: P;
  /** Aborted when params change, on `reload()`, `set()`, or when the resource is destroyed. */
  abortSignal: AbortSignal;
  /** Status before this load started. */
  previous: { status: ResourceStatus };
}

/** Options for `resource()`. */
export interface ResourceOptions<T, P> {
  /**
   * Reactive parameters. A load starts whenever the value changes. Returning
   * `undefined` puts the resource in the `idle` state. When omitted, the
   * resource loads once (and on `reload()`).
   */
  params?: () => P | undefined;
  /** Loads the value. Signals read inside are not tracked. */
  loader: (request: ResourceLoaderParams<P>) => PromiseLike<T>;
  /** Value reported while idle, loading or after an error. */
  defaultValue?: T;
  /**
   * Called once, for the first params: return `{ value }` to start
   * `resolved` with that value instead of running the loader (for example,
   * data the server rendered with). Later params changes load normally.
   */
  initial?: (params: P) => { readonly value: T } | undefined;
  debugName?: string;
}

/** A resource created by `resource()`: its value, status and error as signals, plus controls. */
export interface ResourceRef<T> {
  /** Latest value. Reset to the default value when `params` change. */
  readonly value: Signal<T>;
  readonly status: Signal<ResourceStatus>;
  /** The error from the last failed load, otherwise `undefined`. */
  readonly error: Signal<unknown>;
  /** True while `loading` or `reloading`. */
  readonly isLoading: Signal<boolean>;
  /**
   * Re-runs the loader with the current params, keeping the current value
   * while loading. Returns `false` (and does nothing) if the resource is idle,
   * already loading, or destroyed.
   */
  reload(): boolean;
  /** Overrides the value locally, aborting any load in progress. */
  set(value: T): void;
  update(updateFn: (value: T) => T): void;
  /**
   * Aborts any load in progress (its status becomes `idle`) and stops
   * reacting to `params`. Also happens when the owner scope the resource was
   * created in (a component, a view) is disposed.
   */
  destroy(): void;
}

/**
 * Exposes the result of an asynchronous operation as signals.
 *
 * ```ts
 * const user = resource({
 *   params: () => ({ id: userId() }),
 *   loader: ({ params, abortSignal }) =>
 *     fetch(`/api/users/${params.id}`, { signal: abortSignal }).then((r) => r.json()),
 * });
 * user.value(); user.status(); user.error();
 * ```
 *
 * Only the most recent load can update the resource: earlier loads are
 * aborted and their late results are ignored.
 */
export function resource<T, P = void>(
  options: ResourceOptions<T, P> & { defaultValue: T },
): ResourceRef<T>;
export function resource<T, P = void>(options: ResourceOptions<T, P>): ResourceRef<T | undefined>;
export function resource<T, P>(options: ResourceOptions<T, P>): ResourceRef<T | undefined> {
  const defaultValue = options.defaultValue;
  const name = options.debugName;
  const value = signal<T | undefined>(defaultValue, name ? { debugName: `${name}.value` } : {});
  const status = signal<ResourceStatus>('idle');
  const error = signal<unknown>(undefined);
  const reloadTrigger = signal(0);

  let requestId = 0;
  let controller: AbortController | null = null;
  let reloadRequested = false;
  let destroyed = false;
  let firstRun = true;

  const cancelInFlight = (): void => {
    requestId++;
    controller?.abort();
    controller = null;
  };

  // Only the newest, non-aborted load may write. The abort check also covers
  // disposal by an owner scope, which aborts via the effect cleanup.
  const settle = (id: number, ac: AbortController, apply: () => void): void => {
    if (id !== requestId || ac.signal.aborted || destroyed) return;
    controller = null;
    batch(apply);
  };

  /** Stops loading for good: an unfinished load ends as `idle`. */
  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    cancelInFlight();
    effectRef.destroy();
    const s = untracked(status);
    if (s === 'loading' || s === 'reloading') status.set('idle');
  };

  const effectRef = effect(
    (onCleanup) => {
      reloadTrigger();
      // Consume the reload flag first, so an early return below can't leak it
      // into the next (params-triggered) run.
      const isReload = reloadRequested;
      reloadRequested = false;

      let params: P | undefined;
      try {
        params = options.params ? options.params() : undefined;
      } catch (err) {
        cancelInFlight();
        error.set(err);
        status.set('error');
        return;
      }

      if (options.params && params === undefined) {
        cancelInFlight();
        value.set(defaultValue);
        error.set(undefined);
        status.set('idle');
        return;
      }

      if (firstRun) {
        firstRun = false;
        const seed = options.initial ? untracked(() => options.initial?.(params as P)) : undefined;
        if (seed !== undefined) {
          cancelInFlight();
          value.set(seed.value);
          error.set(undefined);
          status.set('resolved');
          return;
        }
      }

      cancelInFlight();
      const id = requestId;
      const ac = new AbortController();
      controller = ac;
      onCleanup(() => {
        ac.abort();
      });

      const previousStatus = untracked(status);
      if (!isReload) value.set(defaultValue);
      error.set(undefined);
      status.set(isReload ? 'reloading' : 'loading');

      let pending: PromiseLike<T>;
      try {
        pending = untracked(() =>
          options.loader({
            params: params as P,
            abortSignal: ac.signal,
            previous: { status: previousStatus },
          }),
        );
      } catch (err) {
        settle(id, ac, () => {
          error.set(err);
          status.set('error');
        });
        return;
      }

      // Untyped callers can return anything; report it instead of crashing the effect.
      if (typeof (pending as Partial<PromiseLike<T>> | null)?.then !== 'function') {
        settle(id, ac, () => {
          error.set(
            new TypeError(
              `LIPI-R008: The loader of resource${name ? ` '${name}'` : ''} must return a Promise (or thenable).`,
            ),
          );
          status.set('error');
        });
        return;
      }

      pending.then(
        (result) => {
          settle(id, ac, () => {
            value.set(result);
            status.set('resolved');
          });
        },
        (err: unknown) => {
          settle(id, ac, () => {
            error.set(err);
            status.set('error');
          });
        },
      );
    },
    name ? { debugName: name } : {},
  );

  const isLoading = computed(() => {
    const s = status();
    return s === 'loading' || s === 'reloading';
  });

  const setLocal = (next: T | undefined): void => {
    if (destroyed) return;
    cancelInFlight();
    batch(() => {
      value.set(next);
      error.set(undefined);
      status.set('local');
    });
  };

  // Disposed with the owner scope it was created in (a component, a view).
  const owner = getActiveOwner();
  if (owner !== null) addCleanup(owner, destroy);

  return {
    value: value.asReadonly(),
    status: status.asReadonly(),
    error: error.asReadonly(),
    isLoading,
    reload: () => {
      const s = untracked(status);
      if (destroyed || s === 'idle' || s === 'loading' || s === 'reloading') return false;
      reloadRequested = true;
      reloadTrigger.update((n) => n + 1);
      return true;
    },
    set: setLocal,
    update: (updateFn) => {
      setLocal(updateFn(untracked(value)));
    },
    destroy,
  };
}

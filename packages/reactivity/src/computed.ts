import { SIGNAL, type CreateComputedOptions, type Signal } from './api.js';
import { COMPUTED_NODE, ReactiveNode, refreshComputed, track, type EqualFn } from './graph.js';

/**
 * Creates a read-only signal derived from other signals.
 *
 * The derivation is lazy (it runs on first read) and memoized (it re-runs
 * only when a dependency changed). If it throws, the error is cached and
 * rethrown on every read until a dependency changes.
 *
 * ```ts
 * const doubled = computed(() => count() * 2);
 * ```
 */
export function computed<T>(computation: () => T, options?: CreateComputedOptions<T>): Signal<T> {
  const node = new ReactiveNode(
    COMPUTED_NODE,
    undefined,
    (options?.equal ?? Object.is) as EqualFn,
    options?.debugName,
  );
  node.compute = computation;

  const getter = (() => {
    refreshComputed(node);
    track(node);
    if (node.hasError) throw node.value;
    return node.value;
  }) as Signal<T>;
  Object.defineProperty(getter, SIGNAL, { value: node });
  return getter;
}

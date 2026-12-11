/**
 * Helpers for this package's own tests: inspect the dependency graph to
 * prove that subscriptions are released. Excluded from the package build.
 * @internal
 */
import { SIGNAL, type Signal } from './api.js';
import type { ReactiveNode } from './graph.js';

export function nodeOf(s: Signal<unknown>): ReactiveNode {
  return s[SIGNAL];
}

/** Number of live subscribers of a signal or computed. */
export function subscriberCount(s: Signal<unknown>): number {
  let n = 0;
  for (let e = nodeOf(s).targets; e !== null; e = e.nextTarget) n++;
  return n;
}

/** Number of dependencies recorded for a computed. */
export function sourceCount(s: Signal<unknown>): number {
  let n = 0;
  for (let e = nodeOf(s).sources; e !== null; e = e.nextSource) n++;
  return n;
}

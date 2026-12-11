import { setActiveConsumer } from './graph.js';

/**
 * Runs `fn` without tracking: signals read inside do not become dependencies
 * of the surrounding computed or effect.
 *
 * ```ts
 * effect(() => log(count(), untracked(() => user())));  // re-runs only on count changes
 * ```
 */
export function untracked<T>(fn: () => T): T {
  const prev = setActiveConsumer(null);
  try {
    return fn();
  } finally {
    setActiveConsumer(prev);
  }
}

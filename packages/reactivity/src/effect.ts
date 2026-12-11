import {
  CLEAN,
  EFFECT_NODE,
  endTracking,
  isComputing,
  ReactiveNode,
  startTracking,
} from './graph.js';
import {
  addCleanup,
  createOwner,
  disposeOwner,
  resetOwner,
  setActiveOwner,
  type Owner,
} from './owner.js';
import { batch } from './scheduler.js';

/** Registers a function that runs before the effect's next run and when it is destroyed. */
export type EffectCleanupRegisterFn = (cleanup: () => void) => void;

/** Handle returned by {@link effect}. */
export interface EffectRef {
  /** Stops the effect, runs its cleanups and disposes effects created inside it. Idempotent. */
  destroy(): void;
}

/** Options for `effect()`. */
export interface CreateEffectOptions {
  /** Name shown in error messages and developer tools. */
  debugName?: string;
}

/**
 * Runs `fn` immediately and again whenever a signal it read changes.
 *
 * - Dependencies are re-collected on every run.
 * - Re-runs are synchronous: right after a write, or when the outermost
 *   {@link batch} ends.
 * - Effects created while another effect (or an owner scope) is active are
 *   owned by it and are destroyed when it re-runs or is destroyed.
 *
 * ```ts
 * const ref = effect((onCleanup) => {
 *   const id = setInterval(() => console.log(count()), 1000);
 *   onCleanup(() => clearInterval(id));
 * });
 * ref.destroy();
 * ```
 */
export function effect(
  fn: (onCleanup: EffectCleanupRegisterFn) => void,
  options?: CreateEffectOptions,
): EffectRef {
  if (isComputing()) {
    throw new Error(
      'LIPI-R003: Creating an effect inside a computed is not allowed. Computeds must not have side effects.',
    );
  }

  const node = new ReactiveNode(EFFECT_NODE, undefined, Object.is, options?.debugName);
  const owner = createOwner();
  owner.node = node;

  const onCleanup: EffectCleanupRegisterFn = (cleanup) => {
    addCleanup(owner, cleanup);
  };
  node.run = () => {
    runEffect(node, owner, fn, onCleanup);
  };

  // Writes made during the first run are flushed after it completes. If the
  // first run throws, the caller never receives a handle, so dispose the
  // effect instead of leaving it subscribed.
  try {
    batch(node.run);
  } catch (error) {
    disposeOwner(owner);
    throw error;
  }

  return {
    destroy: () => {
      disposeOwner(owner);
    },
  };
}

function runEffect(
  node: ReactiveNode,
  owner: Owner,
  fn: (onCleanup: EffectCleanupRegisterFn) => void,
  onCleanup: EffectCleanupRegisterFn,
): void {
  // Mark clean *before* running, so writes during the run that affect this
  // effect schedule it again instead of being lost.
  node.state = CLEAN;

  // A failing cleanup from the previous run must not stop this run.
  let cleanupError: { error: unknown } | null = null;
  try {
    resetOwner(owner);
  } catch (error) {
    cleanupError = { error };
  }

  const prevConsumer = startTracking(node);
  const prevOwner = setActiveOwner(owner);
  try {
    fn(onCleanup);
  } finally {
    setActiveOwner(prevOwner);
    endTracking(node, prevConsumer);
  }
  if (cleanupError !== null) throw cleanupError.error;
}

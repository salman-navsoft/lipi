/**
 * Effect scheduling (ADR-007): stale effects are flushed synchronously when
 * the outermost batch ends, or right after a write made outside any batch.
 * @internal
 */
import { CHECK, CLEAN, needsRecompute, pendingEffects, type ReactiveNode } from './graph.js';

/** Maximum number of flush passes before a reactive loop is reported. */
export const MAX_FLUSH_PASSES = 100;

let batchDepth = 0;
let flushing = false;

const byCreationOrder = (a: ReactiveNode, b: ReactiveNode): number => a.id - b.id;

/**
 * Runs `fn` and defers effect execution until it returns, so that several
 * signal writes result in a single update. Batches may be nested; effects run
 * when the outermost batch completes, even if `fn` throws.
 *
 * @returns the value returned by `fn`.
 */
export function batch<T>(fn: () => T): T {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    flushIfIdle();
  }
}

/** Flushes pending effects unless a batch or a flush is already in progress. */
export function flushIfIdle(): void {
  if (batchDepth === 0 && !flushing && pendingEffects.length > 0) flush();
}

function flush(): void {
  flushing = true;
  let errors: unknown[] | null = null;
  let passes = 0;
  try {
    while (pendingEffects.length > 0) {
      if (++passes > MAX_FLUSH_PASSES) {
        const culprits = pendingEffects.splice(0);
        for (const node of culprits) node.state = CLEAN;
        const names = culprits.map((n) => n.debugName ?? `#${n.id}`).join(', ');
        throw new Error(
          `LIPI-R001: Possible infinite reactive loop: effects were still being re-triggered after ${MAX_FLUSH_PASSES} passes (last triggered: ${names}). An effect is probably writing to a signal that it, or an effect it triggers, also reads.`,
        );
      }
      const current = pendingEffects.splice(0);
      if (current.length > 1) current.sort(byCreationOrder);
      for (const node of current) {
        if (node.disposed || node.state === CLEAN) continue;
        try {
          if (node.state === CHECK && !needsRecompute(node)) {
            node.state = CLEAN;
          } else {
            (node.run as () => void)();
          }
        } catch (error) {
          // Clean, so the next change of a source schedules it again.
          node.state = CLEAN;
          (errors ??= []).push(error);
        }
      }
    }
  } finally {
    flushing = false;
  }
  if (errors !== null) {
    throw errors.length === 1
      ? errors[0]
      : new AggregateError(errors, `LIPI-R005: ${errors.length} effects threw during one flush.`);
  }
}

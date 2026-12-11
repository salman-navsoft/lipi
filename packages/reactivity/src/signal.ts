import { SIGNAL, type CreateSignalOptions, type Signal, type WritableSignal } from './api.js';
import {
  isComputing,
  ReactiveNode,
  SIGNAL_NODE,
  signalChanged,
  track,
  type EqualFn,
} from './graph.js';
import { flushIfIdle } from './scheduler.js';

/**
 * Creates a writable signal holding `initialValue`.
 *
 * ```ts
 * const count = signal(0);
 * count();                 // 0 (tracked when read inside computed/effect)
 * count.set(5);
 * count.update((v) => v + 1);
 * ```
 */
export function signal<T>(initialValue: T, options?: CreateSignalOptions<T>): WritableSignal<T> {
  const node = new ReactiveNode(
    SIGNAL_NODE,
    initialValue,
    (options?.equal ?? Object.is) as EqualFn,
    options?.debugName,
  );

  const getter = (() => {
    track(node);
    return node.value;
  }) as WritableSignal<T>;

  let readonlyView: Signal<T> | undefined;

  Object.defineProperty(getter, SIGNAL, { value: node });
  getter.set = (value: T) => {
    setSignalValue(node, value);
  };
  getter.update = (updateFn: (value: T) => T) => {
    setSignalValue(node, updateFn(node.value as T));
  };
  getter.asReadonly = () => {
    if (readonlyView === undefined) {
      const view = (() => getter()) as Signal<T>;
      Object.defineProperty(view, SIGNAL, { value: node });
      readonlyView = view;
    }
    return readonlyView;
  };
  return getter;
}

function setSignalValue(node: ReactiveNode, value: unknown): void {
  if (isComputing()) {
    throw new Error(
      `LIPI-R002: Writing to signal${node.debugName ? ` '${node.debugName}'` : ''} inside a computed is not allowed. Computeds must not have side effects; use an effect instead.`,
    );
  }
  if (node.equal(node.value, value)) return;
  node.value = value;
  signalChanged(node);
  flushIfIdle();
}

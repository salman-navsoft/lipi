/**
 * `@for (item of items; track key) {…} @empty {…}` — keyed list rendering.
 *
 * Rows are matched by their track key and reused: an existing row only gets
 * its `item`/`index` signals updated (so only the bindings that read them
 * change). Reordering moves the minimum number of rows, keeping the longest
 * increasing subsequence of old positions in place. Fast paths: common
 * prefix/suffix, append-only, remove-only, create-all and clear-all.
 */
import { effect, signal, untracked, type Signal, type WritableSignal } from '@lipi-js/reactivity';
import { disposeOwner, getActiveOwner, type Owner } from '@lipi-js/reactivity/internal';
import {
  anchorParent,
  destroyView,
  hasLeaveAnimations,
  insertView,
  renderView,
  type View,
} from './view.js';

/** What each row's render function receives. */
export interface ForRowContext<T> {
  readonly item: Signal<T>;
  readonly index: Signal<number>;
  /** Total number of rows (`$count`). */
  readonly count: Signal<number>;
}

interface Row<T> {
  readonly key: unknown;
  readonly item: WritableSignal<T>;
  readonly index: WritableSignal<number>;
  readonly view: View;
}

/**
 * Indices (into `seq`) of a longest strictly increasing subsequence,
 * ignoring entries equal to -1. O(n log n).
 */
export function longestIncreasingSubsequence(seq: ArrayLike<number>): Set<number> {
  const tails: number[] = []; // index into seq of the smallest tail for each length
  const prev = new Int32Array(seq.length).fill(-1);
  for (let i = 0; i < seq.length; i++) {
    const v = seq[i] as number;
    if (v === -1) continue;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((seq[tails[mid] as number] as number) < v) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1] as number;
    tails[lo] = i;
  }
  const result = new Set<number>();
  let k = tails.length > 0 ? (tails[tails.length - 1] as number) : -1;
  while (k !== -1) {
    result.add(k);
    k = prev[k] as number;
  }
  return result;
}

/**
 * Template instruction for `@for`: renders one row per item before `anchor`, keyed by `track`.
 * Rows with known keys are reused and moved; `emptyRender` renders the `@empty` block.
 */
export function forBlock<T>(
  anchor: Node,
  items: () => Iterable<T> | null | undefined,
  track: (item: T, index: number) => unknown,
  render: (context: ForRowContext<T>) => unknown,
  emptyRender?: () => unknown,
): void {
  const parentOwner: Owner | null = getActiveOwner();
  const count = signal(0);
  const readonlyCount = count.asReadonly();
  let rows: Row<T>[] = [];
  let emptyView: View | null = null;

  const createRow = (item: T, index: number, key: unknown): Row<T> => {
    const itemSignal = signal(item);
    const indexSignal = signal(index);
    const context: ForRowContext<T> = {
      item: itemSignal.asReadonly(),
      index: indexSignal.asReadonly(),
      count: readonlyCount,
    };
    const view = renderView(parentOwner, () => render(context), 'An @for row', {
      kind: 'anchor',
      anchor,
    });
    return { key, item: itemSignal, index: indexSignal, view };
  };

  const updateRow = (row: Row<T>, item: T, index: number): void => {
    row.item.set(item);
    row.index.set(index);
  };

  const clearRows = (parent: Node): void => {
    const first = rows[0];
    if (
      first !== undefined &&
      !hasLeaveAnimations() &&
      parent.firstChild === first.view.first &&
      parent.lastChild === anchor
    ) {
      // The block owns every child of `parent`: one DOM operation clears it.
      (parent as Element).textContent = '';
      parent.appendChild(anchor);
      for (const row of rows) disposeOwner(row.view.owner);
    } else {
      for (const row of rows) destroyView(row.view);
    }
    rows = [];
  };

  const computeKeys = (list: readonly T[]): unknown[] => {
    const keys = new Array<unknown>(list.length);
    const seen = new Map<unknown, number>();
    for (let i = 0; i < list.length; i++) {
      const key = track(list[i] as T, i);
      const other = seen.get(key);
      if (other !== undefined) {
        throw new Error(
          `LIPI-R101: Duplicate @for track key ${String(key)} at index ${other} and ${i}. Track keys must be unique; use a unique id, or 'track $index'.`,
        );
      }
      seen.set(key, i);
      keys[i] = key;
    }
    return keys;
  };

  const reconcile = (list: readonly T[]): void => {
    const parent = anchorParent(anchor);
    const n = list.length;

    if (n === 0) {
      if (rows.length > 0) clearRows(parent);
      if (emptyRender && emptyView === null) {
        emptyView = renderView(parentOwner, emptyRender, 'An @empty block', {
          kind: 'anchor',
          anchor,
        });
        insertView(emptyView, parent, anchor);
      }
      count.set(0);
      return;
    }
    // Before anything changes: duplicate keys leave the block as it was.
    const keys = computeKeys(list);
    if (emptyView !== null) {
      const old = emptyView;
      emptyView = null;
      destroyView(old);
    }

    const old = rows;
    const next = new Array<Row<T>>(n);
    try {
      update(list, keys, parent, old, next);
    } catch (error) {
      // A row threw while rendering: remove every row of this pass and of the
      // last one, so no row is left in the DOM untracked. The next list
      // renders from scratch.
      const all = new Set<Row<T>>();
      for (const row of old) all.add(row);
      // `next` has holes where the pass stopped.
      for (const row of next as (Row<T> | undefined)[]) if (row !== undefined) all.add(row);
      rows = [];
      for (const row of all) {
        if (row.view.owner.disposed) continue; // already removed (or leaving)
        try {
          destroyView(row.view);
        } catch {
          // Keep removing the others; the original error is rethrown.
        }
      }
      count.set(0);
      throw error;
    }
    rows = next;
    count.set(n);
  };

  const update = (
    list: readonly T[],
    keys: readonly unknown[],
    parent: Node,
    old: readonly Row<T>[],
    next: Row<T>[],
  ): void => {
    const n = list.length;
    if (old.length === 0) {
      const fragment = document.createDocumentFragment();
      for (let i = 0; i < n; i++) {
        const row = createRow(list[i] as T, i, keys[i]);
        next[i] = row;
        insertView(row.view, fragment, null);
      }
      parent.insertBefore(fragment, anchor);
      return;
    }

    let start = 0;
    let oldEnd = old.length - 1;
    let newEnd = n - 1;

    // Common prefix and suffix stay where they are.
    while (start <= oldEnd && start <= newEnd && (old[start] as Row<T>).key === keys[start]) {
      const row = old[start] as Row<T>;
      updateRow(row, list[start] as T, start);
      next[start] = row;
      start++;
    }
    while (oldEnd >= start && newEnd >= start && (old[oldEnd] as Row<T>).key === keys[newEnd]) {
      const row = old[oldEnd] as Row<T>;
      updateRow(row, list[newEnd] as T, newEnd);
      next[newEnd] = row;
      oldEnd--;
      newEnd--;
    }

    const refAfter = (j: number): Node => (j + 1 < n ? (next[j + 1] as Row<T>).view.first : anchor);

    if (start > oldEnd) {
      // Only insertions.
      const ref = refAfter(newEnd);
      for (let j = start; j <= newEnd; j++) {
        const row = createRow(list[j] as T, j, keys[j]);
        next[j] = row;
        insertView(row.view, parent, ref);
      }
    } else if (start > newEnd) {
      // Only removals.
      for (let i = start; i <= oldEnd; i++) destroyView((old[i] as Row<T>).view);
    } else {
      const oldIndexByKey = new Map<unknown, number>();
      for (let i = start; i <= oldEnd; i++) oldIndexByKey.set((old[i] as Row<T>).key, i);

      const span = newEnd - start + 1;
      const sources = new Int32Array(span).fill(-1);
      for (let j = start; j <= newEnd; j++) {
        const oi = oldIndexByKey.get(keys[j]);
        if (oi === undefined) continue;
        oldIndexByKey.delete(keys[j]);
        const row = old[oi] as Row<T>;
        updateRow(row, list[j] as T, j);
        next[j] = row;
        sources[j - start] = oi;
      }
      for (const oi of oldIndexByKey.values()) destroyView((old[oi] as Row<T>).view);

      const stable = longestIncreasingSubsequence(sources);
      let ref = refAfter(newEnd);
      for (let j = newEnd; j >= start; j--) {
        if (sources[j - start] === -1) {
          const row = createRow(list[j] as T, j, keys[j]);
          next[j] = row;
          insertView(row.view, parent, ref);
        } else if (!stable.has(j - start)) {
          insertView((next[j] as Row<T>).view, parent, ref);
        }
        ref = (next[j] as Row<T>).view.first;
      }
    }
  };

  effect(() => {
    const source = items();
    const list: readonly T[] =
      source === null || source === undefined
        ? []
        : Array.isArray(source)
          ? source
          : Array.from(source);
    untracked(() => {
      reconcile(list);
    });
  });
}

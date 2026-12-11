/**
 * `@if` / `@else if` / `@else` and `@switch` blocks. Both select one branch
 * index reactively; a branch's view is created when it becomes active and
 * destroyed when another branch takes over. Re-evaluating to the same branch
 * keeps its view (and its DOM) untouched.
 */
import { effect, signal, untracked, type Signal } from '@lipi-js/reactivity';
import { getActiveOwner } from '@lipi-js/reactivity/internal';
import { anchorParent, destroyView, insertView, renderView, type View } from './view.js';

type BranchRender = (value: Signal<unknown>) => unknown;

/** Keeps the view for `select()`'s branch inserted before `anchor`. */
function conditional(
  anchor: Node,
  select: () => { index: number; value: unknown },
  renderBranch: (index: number) => BranchRender | undefined,
): void {
  const parentOwner = getActiveOwner();
  const value = signal<unknown>(undefined);
  const readonlyValue = value.asReadonly();
  let current = -1;
  let view: View | null = null;

  effect(() => {
    const selected = select();
    untracked(() => {
      value.set(selected.value);
      if (selected.index === current) return;
      if (view !== null) {
        const old = view;
        view = null;
        destroyView(old);
      }
      current = selected.index;
      const render = renderBranch(selected.index);
      if (render === undefined) return;
      view = renderView(parentOwner, () => render(readonlyValue), 'A block branch', {
        kind: 'anchor',
        anchor,
      });
      insertView(view, anchorParent(anchor), anchor);
    });
  });
}

/** One `@if` / `@else if` branch passed to `ifBlock()`. */
export interface IfBranch {
  /** The condition; the first truthy branch wins. */
  readonly when: () => unknown;
  /** Renders the branch; `value` is the condition's value (`@if (x; as v)`). */
  readonly render: BranchRender;
}

/**
 * `@if (a) {…} @else if (b) {…} @else {…}`. Conditions are evaluated in order
 * and only up to the first truthy one, so later conditions are not tracked
 * while an earlier one holds.
 */
export function ifBlock(
  anchor: Node,
  branches: readonly IfBranch[],
  elseRender?: () => unknown,
): void {
  conditional(
    anchor,
    () => {
      for (let i = 0; i < branches.length; i++) {
        const v = (branches[i] as IfBranch).when();
        if (v) return { index: i, value: v };
      }
      return { index: elseRender ? branches.length : -1, value: undefined };
    },
    (index) => (index < branches.length ? branches[index]?.render : elseRender),
  );
}

/** One `@case` passed to `switchBlock()`. */
export interface SwitchCase {
  /** The case value, compared with `===` to the switch value. */
  readonly match: () => unknown;
  readonly render: () => unknown;
}

/** `@switch (v) { @case (a) {…} @default {…} }`. The first matching case wins. */
export function switchBlock(
  anchor: Node,
  value: () => unknown,
  cases: readonly SwitchCase[],
  defaultRender?: () => unknown,
): void {
  conditional(
    anchor,
    () => {
      const v = value();
      for (let i = 0; i < cases.length; i++) {
        if ((cases[i] as SwitchCase).match() === v) return { index: i, value: v };
      }
      return { index: defaultRender ? cases.length : -1, value: v };
    },
    (index) => (index < cases.length ? cases[index]?.render : defaultRender),
  );
}

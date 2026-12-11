/**
 * Views: a rendered piece of DOM (a contiguous range of sibling nodes) plus
 * the owner scope of its effects, listeners and child views.
 */
import { untracked } from '@lipi-js/reactivity';
import { createOwner, disposeOwner, runWithOwner, type Owner } from '@lipi-js/reactivity/internal';
import { beginView, endView, recordViewStart, type ViewPlace } from './hydration.js';

const FRAGMENT_NODE = 11;

export interface View {
  readonly owner: Owner;
  /** First and last node of the view's range. */
  readonly first: Node;
  readonly last: Node;
  /** Nodes not yet inserted (a fragment or a single node); `null` once inserted. */
  pending: Node | null;
}

function asNode(result: unknown, what: string): Node {
  if (typeof result === 'object' && result !== null && 'nodeType' in result) return result as Node;
  throw new Error(
    `LIPI-R103: ${what} must return a DOM Node, but returned ${result === null ? 'null' : typeof result}.`,
  );
}

/**
 * Runs `render` (untracked) in a new owner scope that is a child of
 * `parentOwner`. If `render` throws, the scope is disposed and the error
 * rethrown. `place` says where the view will be inserted: the server
 * records it, and hydration uses it to claim the server's nodes.
 */
export function renderView(
  parentOwner: Owner | null,
  render: () => unknown,
  what = 'A view render function',
  place?: ViewPlace,
): View {
  const owner = createOwner(parentOwner);
  let node: Node;
  beginView(place, what);
  try {
    node = asNode(
      runWithOwner(owner, () => untracked(render)),
      what,
    );
  } catch (error) {
    disposeOwner(owner);
    throw error;
  } finally {
    endView();
  }
  let view: View;
  if (node.nodeType === FRAGMENT_NODE) {
    // An empty view still needs a node to mark its position.
    if (node.firstChild === null) node.appendChild(document.createTextNode(''));
    view = { owner, first: node.firstChild as Node, last: node.lastChild as Node, pending: node };
  } else {
    view = { owner, first: node, last: node, pending: node };
  }
  if (place?.kind === 'anchor') recordViewStart(view.first, place.anchor);
  return view;
}

/** Inserts a view before `ref` (or moves it there if already inserted). */
export function insertView(view: View, parent: Node, ref: Node | null): void {
  if (view.pending !== null) {
    parent.insertBefore(view.pending, ref);
    view.pending = null;
    return;
  }
  if (view.first === view.last) {
    parent.insertBefore(view.first, ref);
    return;
  }
  let node: Node | null = view.first;
  while (node !== null) {
    const next: Node | null = node.nextSibling;
    parent.insertBefore(node, ref);
    if (node === view.last) break;
    node = next;
  }
}

/** Removes a view's nodes from the DOM (without disposing it). */
export function detachView(view: View): void {
  if (view.pending !== null) return;
  let node: Node | null = view.first;
  while (node !== null) {
    const next: Node | null = node.nextSibling;
    node.parentNode?.removeChild(node);
    if (node === view.last) break;
    node = next;
  }
}

interface LeaveAnimation {
  readonly element: Element;
  readonly run: () => Promise<void>;
}

/** Leave animations of live elements (registered by @lipi-js/animations). */
const leaveAnimations = new Set<LeaveAnimation>();

/**
 * Registers an animation to run when `element` leaves because its view is
 * destroyed; the view's nodes stay in the DOM until it settles. Returns a
 * function that unregisters it.
 */
export function registerLeaveAnimation(element: Element, run: () => Promise<void>): () => void {
  const entry: LeaveAnimation = { element, run };
  leaveAnimations.add(entry);
  return () => {
    leaveAnimations.delete(entry);
  };
}

/** Whether any leave animation is registered (blocks skip bulk removal then). */
export function hasLeaveAnimations(): boolean {
  return leaveAnimations.size > 0;
}

function viewNodes(view: View): Node[] {
  const nodes: Node[] = [];
  if (view.pending !== null) return nodes;
  for (let n: Node | null = view.first; n !== null; n = n.nextSibling) {
    nodes.push(n);
    if (n === view.last) break;
  }
  return nodes;
}

/**
 * Disposes a view's scope and removes its nodes. When elements in it have
 * leave animations, the nodes are removed once those animations settle.
 */
export function destroyView(view: View): void {
  const leaving: LeaveAnimation[] = [];
  if (leaveAnimations.size > 0) {
    const nodes = viewNodes(view);
    for (const entry of leaveAnimations) {
      if (nodes.some((n) => n === entry.element || n.contains(entry.element))) leaving.push(entry);
    }
  }
  if (leaving.length === 0) {
    try {
      disposeOwner(view.owner);
    } finally {
      detachView(view);
    }
    return;
  }
  const nodes = viewNodes(view);
  try {
    disposeOwner(view.owner);
  } finally {
    const remove = (): void => {
      for (const n of nodes) n.parentNode?.removeChild(n);
    };
    void Promise.allSettled(leaving.map((entry) => entry.run())).then(remove);
  }
}

/** The parent node a block inserts into: wherever its anchor currently is. */
export function anchorParent(anchor: Node): Node {
  const parent = anchor.parentNode;
  if (parent === null) {
    throw new Error(
      'LIPI-R104: A block anchor is not attached to any parent node. Was the DOM around a LIPI block changed by other code? Otherwise this is probably a bug in LIPI; please report it.',
    );
  }
  return parent;
}

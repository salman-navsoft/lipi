/**
 * Ownership tree (ADR-005). Every effect, and every scope the runtime creates
 * for a view or component, is an `Owner`. Disposing an owner first runs its
 * dispose hooks (e.g. a component's ngOnDestroy), then disposes its children
 * (newest first), then runs its cleanup callbacks (newest first), then
 * releases the effect's dependencies.
 * @internal
 */
import { releaseSources, setActiveConsumer, type ReactiveNode } from './graph.js';
import { batch } from './scheduler.js';

export class Owner {
  parent: Owner | null = null;
  firstChild: Owner | null = null;
  lastChild: Owner | null = null;
  prevSibling: Owner | null = null;
  nextSibling: Owner | null = null;
  cleanups: (() => void)[] | null = null;
  /** Run once, before anything else, when the owner is permanently disposed. */
  disposeHooks: (() => void)[] | null = null;
  disposed = false;
  /** The effect node this owner belongs to, if any. */
  node: ReactiveNode | null = null;

  constructor(parent: Owner | null) {
    if (parent !== null) {
      this.parent = parent;
      this.prevSibling = parent.lastChild;
      if (parent.lastChild !== null) parent.lastChild.nextSibling = this;
      else parent.firstChild = this;
      parent.lastChild = this;
    }
  }
}

let activeOwner: Owner | null = null;

/** Returns the owner that new effects and scopes attach to. */
export function getActiveOwner(): Owner | null {
  return activeOwner;
}

export function setActiveOwner(owner: Owner | null): Owner | null {
  const prev = activeOwner;
  activeOwner = owner;
  return prev;
}

/** Creates an owner scope; by default a child of the active owner. */
export function createOwner(parent: Owner | null = activeOwner): Owner {
  if (parent?.disposed) {
    throw new Error(
      'LIPI-R007: Cannot create an effect or scope inside an owner that has already been disposed.',
    );
  }
  return new Owner(parent);
}

/** Runs `fn` with `owner` as the active owner. */
export function runWithOwner<T>(owner: Owner | null, fn: () => T): T {
  const prev = setActiveOwner(owner);
  try {
    return fn();
  } finally {
    activeOwner = prev;
  }
}

/** Registers a callback that runs when `owner` is disposed (or its effect re-runs). */
export function addCleanup(owner: Owner, cleanup: () => void): void {
  if (owner.disposed) {
    throw new Error('LIPI-R006: Cannot register a cleanup on an owner that is already disposed.');
  }
  (owner.cleanups ??= []).push(cleanup);
}

/**
 * Registers a callback that runs when `owner` is permanently disposed, after
 * its children and before its cleanups. Unlike {@link addCleanup}, it does not run when
 * an effect merely re-runs.
 */
export function addDisposeHook(owner: Owner, hook: () => void): void {
  if (owner.disposed) {
    throw new Error(
      'LIPI-R006: Cannot register a dispose hook on an owner that is already disposed.',
    );
  }
  (owner.disposeHooks ??= []).push(hook);
}

function detach(owner: Owner): void {
  const parent = owner.parent;
  if (parent === null) return;
  if (owner.prevSibling !== null) owner.prevSibling.nextSibling = owner.nextSibling;
  else parent.firstChild = owner.nextSibling;
  if (owner.nextSibling !== null) owner.nextSibling.prevSibling = owner.prevSibling;
  else parent.lastChild = owner.prevSibling;
  owner.parent = owner.prevSibling = owner.nextSibling = null;
}

/**
 * Disposes children and runs cleanups but keeps the owner usable. Used before
 * an effect re-runs. Errors from cleanups are collected; the first one is
 * rethrown after every cleanup has run.
 */
export function resetOwner(owner: Owner): void {
  let firstError: { error: unknown } | null = null;

  for (let child = owner.lastChild; child !== null; child = owner.lastChild) {
    try {
      disposeOwner(child);
    } catch (error) {
      firstError ??= { error };
    }
  }

  const cleanups = owner.cleanups;
  if (cleanups !== null) {
    owner.cleanups = null;
    const prevConsumer = setActiveConsumer(null);
    const prevOwner = setActiveOwner(null);
    try {
      for (let i = cleanups.length - 1; i >= 0; i--) {
        try {
          (cleanups[i] as () => void)();
        } catch (error) {
          firstError ??= { error };
        }
      }
    } finally {
      setActiveConsumer(prevConsumer);
      setActiveOwner(prevOwner);
    }
  }

  if (firstError !== null) throw firstError.error;
}

/**
 * Permanently disposes `owner` and everything it owns. Idempotent.
 *
 * Order: child owners first (so a component's child components are
 * destroyed before it, while the services it provides still exist), then
 * dispose hooks, then cleanups. It runs as a batch: effects that teardown
 * code makes stale run after it, and disposed ones not at all.
 */
export function disposeOwner(owner: Owner): void {
  if (owner.disposed) return;
  owner.disposed = true;
  batch(() => {
    disposeOwnerNow(owner);
  });
}

function disposeOwnerNow(owner: Owner): void {
  let firstError: { error: unknown } | null = null;
  for (let child = owner.lastChild; child !== null; child = owner.lastChild) {
    try {
      disposeOwner(child);
    } catch (error) {
      firstError ??= { error };
    }
  }

  const hooks = owner.disposeHooks;
  if (hooks !== null) {
    owner.disposeHooks = null;
    const prevConsumer = setActiveConsumer(null);
    try {
      for (const hook of hooks) {
        try {
          hook();
        } catch (error) {
          firstError ??= { error };
        }
      }
    } finally {
      setActiveConsumer(prevConsumer);
    }
  }

  detach(owner);
  const node = owner.node;
  if (node !== null) {
    node.disposed = true;
    // A running effect releases its sources when its run ends (endTracking).
    if (!node.running) releaseSources(node);
  }
  try {
    resetOwner(owner);
  } catch (error) {
    firstError ??= { error };
  }
  if (firstError !== null) throw firstError.error;
}

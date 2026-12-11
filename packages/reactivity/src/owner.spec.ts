import { describe, expect, it, vi } from 'vitest';
import { effect, signal } from './index.js';
import {
  addCleanup,
  addDisposeHook,
  createOwner,
  disposeOwner,
  getActiveOwner,
  runWithOwner,
} from './internal.js';
import { subscriberCount } from './test-utils.js';

describe('owner scopes (internal)', () => {
  it('attaches effects created inside runWithOwner and disposes them with the owner', () => {
    const s = signal(0);
    const owner = createOwner(null);
    const spy = vi.fn(() => s());
    runWithOwner(owner, () => {
      effect(spy);
      effect(spy);
    });
    expect(subscriberCount(s)).toBe(2);
    disposeOwner(owner);
    s.set(1);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(subscriberCount(s)).toBe(0);
  });

  it('restores the previous owner after runWithOwner, even on error', () => {
    const owner = createOwner(null);
    expect(getActiveOwner()).toBeNull();
    expect(() =>
      runWithOwner(owner, () => {
        expect(getActiveOwner()).toBe(owner);
        throw new Error('x');
      }),
    ).toThrow('x');
    expect(getActiveOwner()).toBeNull();
  });

  it('disposes children newest-first, then runs own cleanups newest-first', () => {
    const log: string[] = [];
    const root = createOwner(null);
    runWithOwner(root, () => {
      addCleanup(root, () => log.push('root cleanup 1'));
      const a = createOwner();
      addCleanup(a, () => log.push('a'));
      const b = createOwner();
      addCleanup(b, () => log.push('b'));
      runWithOwner(b, () => {
        const b1 = createOwner();
        addCleanup(b1, () => log.push('b1'));
      });
      addCleanup(root, () => log.push('root cleanup 2'));
    });
    disposeOwner(root);
    expect(log).toEqual(['b1', 'b', 'a', 'root cleanup 2', 'root cleanup 1']);
  });

  it('disposing a child detaches it from its parent', () => {
    const log: string[] = [];
    const root = createOwner(null);
    const child = createOwner(root);
    addCleanup(child, () => log.push('child'));
    disposeOwner(child);
    disposeOwner(root);
    expect(log).toEqual(['child']);
    expect(root.firstChild).toBeNull();
  });

  it('is idempotent and rejects cleanups after disposal', () => {
    const owner = createOwner(null);
    const cleanup = vi.fn();
    addCleanup(owner, cleanup);
    disposeOwner(owner);
    disposeOwner(owner);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(() => {
      addCleanup(owner, () => undefined);
    }).toThrow(/LIPI-R006/);
  });

  it('runs every cleanup even if one throws, then rethrows the first error', () => {
    const owner = createOwner(null);
    const after = vi.fn();
    addCleanup(owner, after);
    addCleanup(owner, () => {
      throw new Error('first');
    });
    addCleanup(owner, () => {
      throw new Error('second');
    });
    expect(() => {
      disposeOwner(owner);
    }).toThrow('second'); // newest runs first
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('disposes children first, then runs dispose hooks, then cleanups — but not on effect re-runs', () => {
    const log: string[] = [];
    const s = signal(0);
    const owner = createOwner(null);
    runWithOwner(owner, () => {
      effect((onCleanup) => {
        s();
        onCleanup(() => log.push('effect cleanup'));
      });
    });
    addCleanup(owner, () => log.push('owner cleanup'));
    addDisposeHook(owner, () => log.push('dispose hook'));
    s.set(1);
    expect(log).toEqual(['effect cleanup']); // effect re-run: no dispose hook
    log.length = 0;
    disposeOwner(owner);
    expect(log).toEqual(['effect cleanup', 'dispose hook', 'owner cleanup']);
  });

  it('runs no effect while an owner is being disposed', () => {
    const log: string[] = [];
    const s = signal(0);
    const owner = createOwner(null);
    const child = createOwner(owner);
    runWithOwner(child, () => {
      effect(() => log.push(`child effect ${String(s())}`));
    });
    const survivor = createOwner(null);
    runWithOwner(survivor, () => {
      effect(() => log.push(`other effect ${String(s())}`));
    });
    addDisposeHook(child, () => {
      s.set(1);
      log.push('child hook');
    });
    addDisposeHook(owner, () => {
      s.set(2);
      log.push('owner hook');
    });
    log.length = 0;
    disposeOwner(owner);
    // The write's effects run once, after teardown; disposed ones not at all.
    expect(log).toEqual(['child hook', 'owner hook', 'other effect 2']);
  });

  it('runs dispose hooks untracked and still disposes when a hook throws', () => {
    const cleanup = vi.fn();
    const owner = createOwner(null);
    addCleanup(owner, cleanup);
    addDisposeHook(owner, () => {
      throw new Error('hook failed');
    });
    expect(() => {
      disposeOwner(owner);
    }).toThrow('hook failed');
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(() => {
      addDisposeHook(owner, () => undefined);
    }).toThrow(/LIPI-R006/);
  });

  it('releases all subscriptions of many effects', () => {
    const s = signal(0);
    const owner = createOwner(null);
    runWithOwner(owner, () => {
      for (let i = 0; i < 10_000; i++) effect(() => s());
    });
    expect(subscriberCount(s)).toBe(10_000);
    disposeOwner(owner);
    expect(subscriberCount(s)).toBe(0);
    expect(owner.firstChild).toBeNull();
  });
});

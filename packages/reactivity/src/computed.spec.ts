import { describe, expect, it, vi } from 'vitest';
import { computed, effect, signal, untracked } from './index.js';
import { sourceCount, subscriberCount } from './test-utils.js';

describe('computed', () => {
  it('derives a value', () => {
    const count = signal(2);
    const doubled = computed(() => count() * 2);
    expect(doubled()).toBe(4);
    count.set(5);
    expect(doubled()).toBe(10);
  });

  it('is lazy: does not run until read', () => {
    const fn = vi.fn(() => 1);
    const c = computed(fn);
    expect(fn).not.toHaveBeenCalled();
    c();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('is memoized: re-runs only after a dependency changed', () => {
    const s = signal(1);
    const fn = vi.fn(() => s() + 1);
    const c = computed(fn);
    c();
    c();
    expect(fn).toHaveBeenCalledTimes(1);
    s.set(2);
    expect(fn).toHaveBeenCalledTimes(1); // still lazy
    expect(c()).toBe(3);
    c();
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('does not recompute when an unrelated signal changes', () => {
    const a = signal(1);
    const b = signal(1);
    const fn = vi.fn(() => a());
    const c = computed(fn);
    effect(() => c());
    b.set(2);
    c();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('is glitch-free in a diamond and computes the join once', () => {
    //     a
    //    / \
    //   b   c
    //    \ /
    //     d
    const a = signal(1);
    const b = computed(() => a() + 1);
    const c = computed(() => a() * 10);
    const dFn = vi.fn(() => `${b()}:${c()}`);
    const d = computed(dFn);
    const seen: string[] = [];
    effect(() => seen.push(d()));
    a.set(2);
    expect(seen).toEqual(['2:10', '3:20']);
    expect(dFn).toHaveBeenCalledTimes(2);
  });

  it('stops propagation when a recomputed value is equal (equality cut-off)', () => {
    const n = signal(2);
    const parity = computed(() => n() % 2);
    const downstream = vi.fn(() => parity());
    const view = computed(downstream);
    const effectRuns = vi.fn(() => view());
    effect(effectRuns);
    n.set(4); // parity stays 0
    expect(downstream).toHaveBeenCalledTimes(1);
    expect(effectRuns).toHaveBeenCalledTimes(1);
    n.set(5);
    expect(downstream).toHaveBeenCalledTimes(2);
    expect(effectRuns).toHaveBeenCalledTimes(2);
  });

  it('supports a custom equality function', () => {
    const s = signal([1, 2]);
    const sum = computed(() => [s().reduce((a, b) => a + b, 0)], {
      equal: (a, b) => a[0] === b[0],
    });
    const spy = vi.fn(() => sum());
    effect(spy);
    s.set([2, 1]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('tracks dependencies dynamically', () => {
    const useA = signal(true);
    const a = signal('a');
    const b = signal('b');
    const fn = vi.fn(() => (useA() ? a() : b()));
    const c = computed(fn);
    effect(() => c());
    expect(subscriberCount(b)).toBe(0);

    useA.set(false);
    expect(c()).toBe('b');
    expect(subscriberCount(a)).toBe(0);
    expect(subscriberCount(b)).toBe(1);

    const runs = fn.mock.calls.length;
    a.set('a2'); // no longer a dependency
    c();
    expect(fn).toHaveBeenCalledTimes(runs);
  });

  it('records a dependency read several times only once', () => {
    const s = signal(1);
    const c = computed(() => s() + s() + s());
    expect(c()).toBe(3);
    expect(sourceCount(c)).toBe(1);
  });

  it('works through long chains', () => {
    const root = signal(0);
    let tail = computed(() => root());
    for (let i = 0; i < 1000; i++) {
      const prev = tail;
      tail = computed(() => prev() + 1);
    }
    expect(tail()).toBe(1000);
    root.set(1);
    expect(tail()).toBe(1001);
  });

  describe('errors', () => {
    it('caches a thrown error and rethrows it without recomputing', () => {
      const s = signal(0);
      const fn = vi.fn(() => {
        if (s() === 0) throw new Error('zero');
        return s();
      });
      const c = computed(fn);
      expect(() => c()).toThrow('zero');
      expect(() => c()).toThrow('zero');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('recovers when a dependency changes', () => {
      const s = signal(0);
      const c = computed(() => {
        if (s() === 0) throw new Error('zero');
        return s();
      });
      expect(() => c()).toThrow('zero');
      s.set(3);
      expect(c()).toBe(3);
    });

    it('detects cycles', () => {
      const s = signal(0);
      // eslint-disable-next-line prefer-const -- self-reference needs a later assignment
      let b: () => number;
      const a = computed(() => s() + b());
      b = computed(() => a());
      expect(() => a()).toThrow(/LIPI-R004/);
    });

    it('forbids writing signals inside a computation', () => {
      const s = signal(0);
      const c = computed(() => {
        s.set(1);
        return 1;
      });
      expect(() => c()).toThrow(/LIPI-R002/);
    });

    it('forbids writes even inside untracked() within a computation', () => {
      const s = signal(0);
      const c = computed(() => {
        untracked(() => {
          s.set(1);
        });
      });
      expect(() => {
        c();
      }).toThrow(/LIPI-R002/);
    });

    it('forbids creating effects inside a computation', () => {
      const c = computed(() => effect(() => undefined));
      expect(() => c()).toThrow(/LIPI-R003/);
    });
  });

  describe('memory', () => {
    it('does not subscribe to sources while unobserved', () => {
      const s = signal(1);
      const c = computed(() => s() * 2);
      c();
      // The signal does not reference the unobserved computed, so it can be GC'd.
      expect(subscriberCount(s)).toBe(0);
      s.set(2);
      expect(c()).toBe(4); // still correct by polling versions
    });

    it('subscribes while observed and unsubscribes the whole chain afterwards', () => {
      const s = signal(1);
      const c1 = computed(() => s() + 1);
      const c2 = computed(() => c1() + 1);
      const ref = effect(() => c2());
      expect(subscriberCount(s)).toBe(1);
      expect(subscriberCount(c1)).toBe(1);
      expect(subscriberCount(c2)).toBe(1);
      ref.destroy();
      expect(subscriberCount(s)).toBe(0);
      expect(subscriberCount(c1)).toBe(0);
      expect(subscriberCount(c2)).toBe(0);
    });

    it('stays subscribed while at least one observer remains', () => {
      const s = signal(1);
      const c = computed(() => s());
      const e1 = effect(() => c());
      const e2 = effect(() => c());
      e1.destroy();
      expect(subscriberCount(s)).toBe(1);
      e2.destroy();
      expect(subscriberCount(s)).toBe(0);
    });

    it('re-validates correctly after being unobserved and observed again', () => {
      const s = signal(1);
      const c = computed(() => s() * 10);
      effect(() => c()).destroy();
      s.set(2);
      const seen: number[] = [];
      effect(() => seen.push(c()));
      s.set(3);
      expect(seen).toEqual([20, 30]);
    });
  });
});

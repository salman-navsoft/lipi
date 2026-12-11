import { describe, expect, it, vi } from 'vitest';
import { computed, effect, isSignal, signal } from './index.js';

describe('signal', () => {
  it('returns its initial value', () => {
    expect(signal(42)()).toBe(42);
  });

  it('set() replaces the value', () => {
    const s = signal('a');
    s.set('b');
    expect(s()).toBe('b');
  });

  it('update() derives the new value from the current one', () => {
    const s = signal(1);
    s.update((v) => v + 10);
    expect(s()).toBe(11);
  });

  it('does not notify when the value is Object.is-equal', () => {
    const s = signal(NaN);
    const spy = vi.fn(() => s());
    effect(spy);
    s.set(NaN);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('notifies for -0 vs +0 (Object.is semantics)', () => {
    const s = signal(0);
    const spy = vi.fn(() => s());
    effect(spy);
    s.set(-0);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('supports a custom equality function', () => {
    const s = signal({ id: 1, name: 'a' }, { equal: (a, b) => a.id === b.id });
    const spy = vi.fn(() => s());
    effect(spy);
    s.set({ id: 1, name: 'changed' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(s().name).toBe('a');
    s.set({ id: 2, name: 'b' });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('notifies on mutation only when a new reference is set', () => {
    const list = signal<number[]>([]);
    const spy = vi.fn(() => list().length);
    effect(spy);
    list().push(1); // in-place mutation is invisible to the graph
    list.set(list());
    expect(spy).toHaveBeenCalledTimes(1);
    list.update((l) => [...l, 2]);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  describe('asReadonly()', () => {
    it('reflects the source value and is tracked', () => {
      const s = signal(1);
      const ro = s.asReadonly();
      const seen: number[] = [];
      effect(() => seen.push(ro()));
      s.set(2);
      expect(seen).toEqual([1, 2]);
    });

    it('has no setter and is cached', () => {
      const s = signal(1);
      const ro = s.asReadonly();
      expect('set' in ro).toBe(false);
      expect(s.asReadonly()).toBe(ro);
      expect(isSignal(ro)).toBe(true);
    });
  });
});

describe('isSignal', () => {
  it('recognises signals and computeds', () => {
    expect(isSignal(signal(0))).toBe(true);
    expect(isSignal(computed(() => 0))).toBe(true);
  });

  it('rejects other values', () => {
    expect(isSignal(() => 0)).toBe(false);
    expect(isSignal(null)).toBe(false);
    expect(isSignal({})).toBe(false);
    expect(isSignal(0)).toBe(false);
  });
});

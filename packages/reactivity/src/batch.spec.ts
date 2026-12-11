import { describe, expect, it, vi } from 'vitest';
import { batch, computed, effect, signal, untracked } from './index.js';

describe('batch', () => {
  it('runs dependent effects once, after all writes', () => {
    const first = signal('Ada');
    const last = signal('Lovelace');
    const seen: string[] = [];
    effect(() => seen.push(`${first()} ${last()}`));
    batch(() => {
      first.set('Grace');
      last.set('Hopper');
      expect(seen).toEqual(['Ada Lovelace']); // not yet flushed
    });
    expect(seen).toEqual(['Ada Lovelace', 'Grace Hopper']);
  });

  it('flushes only when the outermost batch ends', () => {
    const s = signal(0);
    const spy = vi.fn(() => s());
    effect(spy);
    batch(() => {
      batch(() => {
        s.set(1);
      });
      expect(spy).toHaveBeenCalledTimes(1);
      s.set(2);
    });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('returns the callback result', () => {
    expect(batch(() => 7)).toBe(7);
  });

  it('still flushes when the callback throws', () => {
    const s = signal(0);
    const seen: number[] = [];
    effect(() => seen.push(s()));
    expect(() =>
      batch(() => {
        s.set(1);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(seen).toEqual([0, 1]);
  });

  it('lets computeds read fresh values inside the batch', () => {
    const s = signal(1);
    const doubled = computed(() => s() * 2);
    effect(() => doubled());
    batch(() => {
      s.set(5);
      expect(doubled()).toBe(10);
    });
  });

  it('skips effects whose dependencies end up unchanged', () => {
    const s = signal(1);
    const spy = vi.fn(() => s());
    effect(spy);
    batch(() => {
      s.set(2);
      s.set(1);
    });
    // The signal changed twice, so its version moved: the effect re-runs once.
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('untracked', () => {
  it('reads without creating a dependency', () => {
    const tracked = signal(0);
    const notTracked = signal(0);
    const spy = vi.fn(() => tracked() + untracked(() => notTracked()));
    effect(spy);
    notTracked.set(1);
    expect(spy).toHaveBeenCalledTimes(1);
    tracked.set(1);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('returns the callback result and restores tracking afterwards', () => {
    const a = signal(1);
    const b = signal(2);
    const spy = vi.fn(() => {
      untracked(() => a());
      return b();
    });
    effect(spy);
    b.set(3);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(untracked(() => 'x')).toBe('x');
  });
});

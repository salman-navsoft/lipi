import { describe, expect, it, vi } from 'vitest';
import { batch, computed, effect, signal, untracked } from './index.js';
import { createOwner, disposeOwner, runWithOwner } from './internal.js';
import { subscriberCount } from './test-utils.js';

describe('effect', () => {
  it('runs immediately and synchronously after each change', () => {
    const count = signal(0);
    const seen: number[] = [];
    effect(() => seen.push(count()));
    expect(seen).toEqual([0]);
    count.set(5);
    expect(seen).toEqual([0, 5]);
    count.update((v) => v + 1);
    expect(seen).toEqual([0, 5, 6]);
  });

  it('only re-runs effects that depend on the changed signal', () => {
    const a = signal(0);
    const b = signal(0);
    const onA = vi.fn(() => a());
    const onB = vi.fn(() => b());
    effect(onA);
    effect(onB);
    a.set(1);
    expect(onA).toHaveBeenCalledTimes(2);
    expect(onB).toHaveBeenCalledTimes(1);
  });

  it('drops dependencies that are no longer read', () => {
    const show = signal(true);
    const detail = signal('x');
    const spy = vi.fn(() => (show() ? detail() : ''));
    effect(spy);
    show.set(false);
    expect(subscriberCount(detail)).toBe(0);
    detail.set('y');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('runs effects in creation order regardless of subscription order', () => {
    const s = signal(0);
    const order: string[] = [];
    const late = signal(0);
    effect(() => {
      late();
      order.push('first');
    });
    effect(() => {
      s();
      order.push('second');
    });
    order.length = 0;
    batch(() => {
      s.set(1); // 'second' is notified first
      late.set(1);
    });
    expect(order).toEqual(['first', 'second']);
  });

  describe('cleanup', () => {
    it('runs cleanups before the next run and on destroy, newest first', () => {
      const s = signal(0);
      const log: string[] = [];
      const ref = effect((onCleanup) => {
        const v = s();
        log.push(`run ${v}`);
        onCleanup(() => log.push(`cleanup-a ${v}`));
        onCleanup(() => log.push(`cleanup-b ${v}`));
      });
      s.set(1);
      ref.destroy();
      expect(log).toEqual([
        'run 0',
        'cleanup-b 0',
        'cleanup-a 0',
        'run 1',
        'cleanup-b 1',
        'cleanup-a 1',
      ]);
    });

    it('does not track signals read inside a cleanup', () => {
      const dep = signal(0);
      const readInCleanup = signal(0);
      const spy = vi.fn((onCleanup: (fn: () => void) => void) => {
        dep();
        onCleanup(() => readInCleanup());
      });
      effect(spy);
      dep.set(1);
      readInCleanup.set(1);
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it('still re-runs when a cleanup throws, then reports the error', () => {
      const s = signal(0);
      const seen: number[] = [];
      effect((onCleanup) => {
        seen.push(s());
        onCleanup(() => {
          throw new Error('cleanup failed');
        });
      });
      expect(() => {
        s.set(1);
      }).toThrow('cleanup failed');
      expect(seen).toEqual([0, 1]);
    });
  });

  describe('destroy', () => {
    it('stops the effect and releases its dependencies', () => {
      const s = signal(0);
      const spy = vi.fn(() => s());
      const ref = effect(spy);
      ref.destroy();
      s.set(1);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(subscriberCount(s)).toBe(0);
    });

    it('is idempotent', () => {
      const cleanup = vi.fn();
      const ref = effect((onCleanup) => {
        onCleanup(cleanup);
      });
      ref.destroy();
      ref.destroy();
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    it('can be called by the effect on itself', () => {
      const s = signal(0);
      const spy = vi.fn();
      const ref: { current?: { destroy(): void } } = {};
      ref.current = effect(() => {
        spy(s());
        if (s() === 1) ref.current?.destroy();
      });
      s.set(1);
      s.set(2);
      expect(spy.mock.calls).toEqual([[0], [1]]);
      expect(subscriberCount(s)).toBe(0);
    });

    it('keeps other subscribers intact when it reads new signals after destroying itself', () => {
      const trigger = signal(0);
      const shared = signal(0);
      const bystander = vi.fn(() => shared());
      effect(bystander);
      const ref: { current?: { destroy(): void } } = {};
      ref.current = effect(() => {
        if (trigger() === 1) {
          ref.current?.destroy();
          shared(); // first read of `shared`, after disposal
        }
      });
      trigger.set(1);
      expect(subscriberCount(shared)).toBe(1);
      shared.set(1);
      expect(bystander).toHaveBeenCalledTimes(2);
    });

    it('prevents a pending run when destroyed earlier in the same flush', () => {
      const s = signal(0);
      const victimRuns = vi.fn<(value: number) => void>();
      const victim: { ref?: { destroy(): void } } = {};
      effect(() => {
        if (s() === 1) victim.ref?.destroy();
      });
      victim.ref = effect(() => {
        victimRuns(s());
      });
      s.set(1);
      expect(victimRuns.mock.calls).toEqual([[0]]);
    });
  });

  describe('nesting', () => {
    it('disposes child effects when the parent re-runs', () => {
      const parentDep = signal(0);
      const childDep = signal(0);
      const childRuns: string[] = [];
      const childCleanups: number[] = [];
      effect(() => {
        const p = parentDep();
        effect((onCleanup) => {
          childRuns.push(`${p}/${childDep()}`);
          onCleanup(() => childCleanups.push(p));
        });
      });
      childDep.set(1);
      parentDep.set(1);
      childDep.set(2);
      // Exactly one child is alive at any time; the old one never sees new values.
      expect(childRuns).toEqual(['0/0', '0/1', '1/1', '1/2']);
      expect(childCleanups).toEqual([0, 0, 1]);
      expect(subscriberCount(childDep)).toBe(1);
    });

    it('does not run a child that its parent disposes in the same flush', () => {
      const s = signal(0);
      const childRuns: number[] = [];
      effect(() => {
        s();
        effect(() => childRuns.push(s()));
      });
      s.set(1);
      // Old child is disposed by the parent re-run; only the new child runs.
      expect(childRuns).toEqual([0, 1]);
    });

    it('disposes children when the parent is destroyed', () => {
      const s = signal(0);
      const child = vi.fn(() => s());
      const ref = effect(() => {
        effect(child);
      });
      ref.destroy();
      s.set(1);
      expect(child).toHaveBeenCalledTimes(1);
      expect(subscriberCount(s)).toBe(0);
    });

    it('throws when created inside a disposed owner', () => {
      const owner = createOwner(null);
      disposeOwner(owner);
      expect(() => runWithOwner(owner, () => effect(() => undefined))).toThrow(/LIPI-R007/);
    });
  });

  describe('writes inside effects', () => {
    it('propagates to downstream effects in the same flush', () => {
      const source = signal(1);
      const mirror = signal(0);
      const seen: number[] = [];
      effect(() => {
        mirror.set(source() * 2);
      });
      effect(() => seen.push(mirror()));
      source.set(5);
      expect(seen).toEqual([2, 10]);
    });

    it('converges when an effect writes to a signal it reads', () => {
      const value = signal(150);
      effect(() => {
        if (value() > 100) value.set(100);
      });
      expect(value()).toBe(100);
      value.set(500);
      expect(value()).toBe(100);
    });

    it('reports an infinite loop and recovers', () => {
      const s = signal(0);
      const ref = effect(
        () => {
          s.set(untracked(s) + 1);
          s();
        },
        { debugName: 'runaway' },
      );
      expect(() => {
        s.set(1000);
      }).toThrow(/LIPI-R001.*runaway/);
      ref.destroy();

      // The scheduler is usable afterwards.
      const ok = signal(0);
      const seen: number[] = [];
      effect(() => seen.push(ok()));
      ok.set(1);
      expect(seen).toEqual([0, 1]);
    });
  });

  describe('errors', () => {
    it('rethrows from the write that triggered it, after running the other effects', () => {
      const s = signal(0);
      const other = vi.fn(() => s());
      effect(() => {
        if (s() === 1) throw new Error('bad');
      });
      effect(other);
      expect(() => {
        s.set(1);
      }).toThrow('bad');
      expect(other).toHaveBeenCalledTimes(2);
    });

    it('keeps a failed effect subscribed so it can recover', () => {
      const s = signal(0);
      const seen: number[] = [];
      effect(() => {
        if (s() === 1) throw new Error('bad');
        seen.push(s());
      });
      expect(() => {
        s.set(1);
      }).toThrow('bad');
      s.set(2);
      expect(seen).toEqual([0, 2]);
    });

    it('aggregates errors from several effects', () => {
      const s = signal(0);
      for (let i = 0; i < 2; i++) {
        effect(() => {
          if (s() === 1) throw new Error(`bad ${i}`);
        });
      }
      try {
        s.set(1);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(AggregateError);
        expect((error as AggregateError).errors.map((e: Error) => e.message)).toEqual([
          'bad 0',
          'bad 1',
        ]);
      }
    });

    it('disposes an effect whose first run throws', () => {
      const s = signal(0);
      const spy = vi.fn(() => {
        s();
        throw new Error('init failed');
      });
      expect(() => effect(spy)).toThrow('init failed');
      s.set(1);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(subscriberCount(s)).toBe(0);
    });

    it('re-runs an effect whose computed dependency starts throwing', () => {
      const s = signal(1);
      const c = computed(() => {
        if (s() < 0) throw new Error('negative');
        return s();
      });
      const seen: unknown[] = [];
      effect(() => {
        try {
          seen.push(c());
        } catch (e) {
          seen.push((e as Error).message);
        }
      });
      s.set(-1);
      s.set(2);
      expect(seen).toEqual([1, 'negative', 2]);
    });
  });

  it('skips a re-run when a computed dependency recomputes to the same value', () => {
    const s = signal(1);
    const isPositive = computed(() => s() > 0);
    const spy = vi.fn(() => isPositive());
    effect(spy);
    s.set(2);
    s.set(3);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

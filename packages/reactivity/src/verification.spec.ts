/**
 * Independent verification tests, written against the public API to probe
 * edge cases the original suites did not target: re-activation of computeds,
 * invalid inputs, error recovery, scale, and resource state transitions.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  batch,
  computed,
  effect,
  isSignal,
  resource,
  signal,
  untracked,
  type ResourceLoaderParams,
} from './index.js';
import { createOwner, disposeOwner, runWithOwner } from './internal.js';
import { subscriberCount } from './test-utils.js';

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('computed re-activation', () => {
  it('is not stale when an unobserved computed later gains an observer', () => {
    const s = signal(1);
    const c = computed(() => s() * 10);
    expect(c()).toBe(10); // unobserved read
    s.set(2); // c is not notified (no subscribers)
    const seen: number[] = [];
    const ref = effect(() => {
      seen.push(c());
    });
    expect(seen).toEqual([20]);
    s.set(3);
    expect(seen).toEqual([20, 30]);
    ref.destroy();
  });

  it('is not stale when observation goes on and off repeatedly', () => {
    const s = signal(0);
    const inner = computed(() => s() + 1);
    const outer = computed(() => inner() * 2);
    for (let i = 0; i < 5; i++) {
      const seen: number[] = [];
      const ref = effect(() => {
        seen.push(outer());
      });
      s.set(s() + 1);
      ref.destroy();
      s.set(s() + 1); // written while unobserved
      expect(outer()).toBe((s() + 1) * 2);
      expect(seen.at(-1)).toBe((s() - 1 + 1) * 2);
    }
    expect(subscriberCount(s)).toBe(0);
    expect(subscriberCount(inner)).toBe(0);
  });

  it('a computed observed through a newly observed intermediate is fresh', () => {
    const s = signal(1);
    const a = computed(() => s() + 1);
    const b = computed(() => a() + 1);
    expect(b()).toBe(3);
    s.set(10);
    let last = 0;
    const ref = effect(() => {
      last = b();
    });
    expect(last).toBe(12);
    s.set(20);
    expect(last).toBe(22);
    ref.destroy();
  });
});

describe('error handling & recovery', () => {
  it('a computed recovers after its dependency stops making it throw', () => {
    const s = signal(0);
    const c = computed(() => {
      if (s() < 0) throw new Error('neg');
      return s();
    });
    s.set(-1);
    expect(() => c()).toThrow('neg');
    expect(() => c()).toThrow('neg'); // cached
    s.set(5);
    expect(c()).toBe(5);
  });

  it('an effect that throws on a re-run keeps running on later changes', () => {
    const s = signal(0);
    const seen: number[] = [];
    const ref = effect(() => {
      const v = s();
      if (v === 1) throw new Error('boom');
      seen.push(v);
    });
    expect(() => {
      s.set(1);
    }).toThrow('boom');
    s.set(2);
    expect(seen).toEqual([0, 2]);
    ref.destroy();
  });

  it('one throwing effect does not stop sibling effects in the same flush', () => {
    const s = signal(0);
    const seen: string[] = [];
    const a = effect(() => {
      if (s() === 1) throw new Error('a');
    });
    const b = effect(() => {
      seen.push(`b${s()}`);
    });
    expect(() => {
      s.set(1);
    }).toThrow('a');
    expect(seen).toEqual(['b0', 'b1']);
    a.destroy();
    b.destroy();
  });

  it('a throwing equal() leaves the signal value unchanged', () => {
    const s = signal(1, {
      equal: () => {
        throw new Error('eq');
      },
    });
    expect(() => {
      s.set(2);
    }).toThrow('eq');
    expect(s()).toBe(1);
  });

  it("a computed's throwing equal() is an error of the computed, and its effects recover", () => {
    const a = signal(1);
    let failOnce = false;
    const c = computed(() => a(), {
      equal: (x, y) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('eq');
        }
        return x === y;
      },
    });
    const seen: unknown[] = [];
    const e = effect(() => {
      try {
        seen.push(c());
      } catch (error) {
        seen.push((error as Error).message);
      }
    });
    failOnce = true;
    a.set(2);
    a.set(3);
    a.set(4);
    expect(seen).toEqual([1, 'eq', 3, 4]);
    e.destroy();
  });

  it('an effect whose computed dependency throws while checking is scheduled again', () => {
    const a = signal(1);
    const c = computed(() => {
      if (a() === 2) throw new Error('two');
      return a() * 10;
    });
    const seen: number[] = [];
    const e = effect(() => {
      seen.push(c());
    });
    expect(() => {
      a.set(2);
    }).toThrow('two');
    a.set(3);
    expect(seen).toEqual([10, 30]);
    e.destroy();
  });

  it('a throwing update() function leaves the value unchanged', () => {
    const s = signal(1);
    expect(() => {
      s.update(() => {
        throw new Error('upd');
      });
    }).toThrow('upd');
    expect(s()).toBe(1);
  });

  it('batch() still flushes effects when its callback throws', () => {
    const s = signal(0);
    const seen: number[] = [];
    const ref = effect(() => {
      seen.push(s());
    });
    expect(() =>
      batch(() => {
        s.set(1);
        throw new Error('in batch');
      }),
    ).toThrow('in batch');
    expect(seen).toEqual([0, 1]);
    ref.destroy();
  });

  it('a self-triggering loop is reported and the graph stays usable', () => {
    const s = signal(0);
    // The first run writes before it reads, so it is not yet subscribed and
    // cannot loop. The next external write triggers the loop.
    const looping = effect(() => {
      s.set(untracked(s) + 1);
      s();
    });
    expect(() => {
      s.set(10);
    }).toThrow('LIPI-R001');
    looping.destroy();
    expect(subscriberCount(s)).toBe(0);
    const seen: number[] = [];
    const ref = effect(() => {
      seen.push(s());
    });
    s.set(-1);
    expect(seen.at(-1)).toBe(-1);
    ref.destroy();
  });
});

describe('loop detection', () => {
  it('throws LIPI-R001 when two effects ping-pong forever, then recovers', () => {
    const a = signal(0);
    const b = signal(0);
    const r1 = effect(() => {
      b.set(a() + 1);
    });
    let threw: unknown;
    try {
      effect(() => {
        a.set(b() + 1);
      });
    } catch (error) {
      threw = error;
    }
    expect(String(threw)).toContain('LIPI-R001');
    // After the error the system must not be stuck in a "flushing" state.
    const c = signal(0);
    const seen: number[] = [];
    const r3 = effect(() => {
      seen.push(c());
    });
    c.set(1);
    expect(seen).toEqual([0, 1]);
    r1.destroy();
    r3.destroy();
  });
});

describe('invalid input', () => {
  it('isSignal rejects look-alikes', () => {
    expect(isSignal(() => 1)).toBe(false);
    expect(isSignal(null)).toBe(false);
    expect(isSignal({})).toBe(false);
    expect(isSignal(signal(1).asReadonly())).toBe(true);
    expect(isSignal(computed(() => 1))).toBe(true);
  });

  it('effect created inside a computed is rejected with LIPI-R003', () => {
    const c = computed(() => effect(() => undefined));
    expect(() => c()).toThrow('LIPI-R003');
  });

  it('writing inside untracked() inside a computed is still rejected', () => {
    const s = signal(0);
    const c = computed(() => {
      untracked(() => {
        s.set(1);
      });
      return 1;
    });
    expect(() => c()).toThrow('LIPI-R002');
  });

  it('NaN is equal to NaN under the default equality (no spurious update)', () => {
    const s = signal(Number.NaN);
    const fn = vi.fn(() => s());
    const ref = effect(fn);
    s.set(Number.NaN);
    expect(fn).toHaveBeenCalledTimes(1);
    ref.destroy();
  });

  it('+0 and -0 are distinct under Object.is', () => {
    const s = signal(0);
    const fn = vi.fn(() => s());
    const ref = effect(fn);
    s.set(-0);
    expect(fn).toHaveBeenCalledTimes(2);
    ref.destroy();
  });
});

describe('cleanup & memory', () => {
  it('destroying an owner with 1,000 effects releases every subscription', () => {
    const s = signal(0);
    const owner = createOwner(null);
    runWithOwner(owner, () => {
      for (let i = 0; i < 1000; i++) effect(() => s());
    });
    expect(subscriberCount(s)).toBe(1000);
    disposeOwner(owner);
    expect(subscriberCount(s)).toBe(0);
  });

  it('an effect that switches branches drops the old dependency', () => {
    const flag = signal(true);
    const a = signal(0);
    const b = signal(0);
    const ref = effect(() => (flag() ? a() : b()));
    expect(subscriberCount(a)).toBe(1);
    flag.set(false);
    expect(subscriberCount(a)).toBe(0);
    expect(subscriberCount(b)).toBe(1);
    ref.destroy();
    expect(subscriberCount(b) + subscriberCount(flag)).toBe(0);
  });

  it('cleanup runs exactly once per run and once on destroy', () => {
    const s = signal(0);
    const cleanup = vi.fn();
    const ref = effect((onCleanup) => {
      s();
      onCleanup(cleanup);
    });
    s.set(1);
    s.set(2);
    expect(cleanup).toHaveBeenCalledTimes(2);
    ref.destroy();
    ref.destroy();
    expect(cleanup).toHaveBeenCalledTimes(3);
  });

  it('an effect can destroy itself during its own run', () => {
    const s = signal(0);
    let runs = 0;
    const holder: { ref?: { destroy(): void } } = {};
    holder.ref = effect(() => {
      runs++;
      if (s() === 1) holder.ref?.destroy();
    });
    s.set(1);
    s.set(2);
    expect(runs).toBe(2);
    expect(subscriberCount(s)).toBe(0);
  });
});

describe('scale', () => {
  it('handles a 1,000-deep computed chain observed by an effect', () => {
    const s = signal(0);
    let c = computed(() => s());
    for (let i = 0; i < 1_000; i++) {
      const prev = c;
      c = computed(() => prev() + 1);
    }
    const last = c;
    let seen = -1;
    const ref = effect(() => {
      seen = last();
    });
    expect(seen).toBe(1_000);
    s.set(5);
    expect(seen).toBe(1_005);
    ref.destroy();
    expect(subscriberCount(s)).toBe(0);
  });

  it('10,000 signals feeding one computed stay correct after a single write', () => {
    const signals = Array.from({ length: 10_000 }, (_, i) => signal(i));
    const sum = computed(() => signals.reduce((acc, s) => acc + s(), 0));
    let last = 0;
    const ref = effect(() => {
      last = sum();
    });
    expect(last).toBe((9_999 * 10_000) / 2);
    signals[5_000]?.set(0);
    expect(last).toBe((9_999 * 10_000) / 2 - 5_000);
    ref.destroy();
  });
});

describe('resource state transitions', () => {
  function deferred<T>(): {
    promise: Promise<T>;
    resolve: (v: T) => void;
    reject: (e: unknown) => void;
  } {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  it('a reload() after a params error does not leak into the next params change', async () => {
    const id = signal(1);
    const calls: ResourceLoaderParams<number>[] = [];
    const r = resource({
      params: () => {
        if (id() < 0) throw new Error('bad id');
        return id();
      },
      loader: (req) => {
        calls.push(req);
        return Promise.resolve(`user${req.params}`);
      },
    });
    await tick();
    expect(r.value()).toBe('user1');

    id.set(-1);
    expect(r.status()).toBe('error');
    expect(r.reload()).toBe(true); // allowed from 'error'
    expect(r.status()).toBe('error'); // params still throw

    id.set(2); // a genuine params change: must be a fresh load, not a reload
    expect(r.status()).toBe('loading');
    expect(r.value()).toBeUndefined();
    await tick();
    expect(r.value()).toBe('user2');
    r.destroy();
  });

  it('a loader that does not return a thenable is reported as an error', () => {
    const r = resource({
      loader: () => 42 as unknown as Promise<number>,
    });
    expect(r.status()).toBe('error');
    expect(r.error()).toBeInstanceOf(TypeError);
    expect(String(r.error())).toContain('LIPI-R008');
    r.destroy();
  });

  it('an earlier rejection arriving after a newer success is ignored', async () => {
    const id = signal(1);
    const pending = new Map<number, ReturnType<typeof deferred<string>>>();
    const r = resource({
      params: () => id(),
      loader: ({ params }) => {
        const d = deferred<string>();
        pending.set(params, d);
        return d.promise;
      },
    });
    id.set(2);
    pending.get(2)?.resolve('two');
    await tick();
    pending.get(1)?.reject(new Error('late'));
    await tick();
    expect(r.status()).toBe('resolved');
    expect(r.value()).toBe('two');
    expect(r.error()).toBeUndefined();
    r.destroy();
  });

  it('reload() returns false after the owning scope is disposed', () => {
    const owner = createOwner(null);
    const r = runWithOwner(owner, () => resource({ loader: () => Promise.resolve(1) }));
    disposeOwner(owner);
    expect(r.reload()).toBe(false);
  });
});

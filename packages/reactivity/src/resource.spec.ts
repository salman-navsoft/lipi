import { describe, expect, it, vi } from 'vitest';
import { effect, resource, signal, type ResourceStatus } from './index.js';
import { createOwner, disposeOwner, runWithOwner } from './internal.js';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets pending promise callbacks run. */
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

describe('resource', () => {
  it('loads once when there are no params', async () => {
    const loader = vi.fn(() => Promise.resolve('data'));
    const r = resource({ loader });
    expect(r.status()).toBe('loading');
    expect(r.isLoading()).toBe(true);
    expect(r.value()).toBeUndefined();
    await settle();
    expect(r.status()).toBe('resolved');
    expect(r.value()).toBe('data');
    expect(r.isLoading()).toBe(false);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('reports a default value while loading', () => {
    const r = resource({ loader: () => new Promise<number[]>(() => undefined), defaultValue: [] });
    expect(r.value()).toEqual([]);
  });

  it('passes params and reloads when they change', async () => {
    const id = signal(1);
    const loader = vi.fn(({ params }: { params: number }) => Promise.resolve(`user ${params}`));
    const r = resource({ params: () => id(), loader });
    await settle();
    expect(r.value()).toBe('user 1');
    id.set(2);
    expect(r.status()).toBe('loading');
    expect(r.value()).toBeUndefined(); // reset on params change
    await settle();
    expect(r.value()).toBe('user 2');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('aborts the previous load and ignores its late result', async () => {
    const id = signal(1);
    const loads: { params: number; signal: AbortSignal; d: Deferred<string> }[] = [];
    const r = resource({
      params: () => id(),
      loader: ({ params, abortSignal }) => {
        const d = deferred<string>();
        loads.push({ params, signal: abortSignal, d });
        return d.promise;
      },
    });
    id.set(2);
    expect(loads[0]?.signal.aborted).toBe(true);
    expect(loads[1]?.signal.aborted).toBe(false);

    loads[1]?.d.resolve('second');
    await settle();
    loads[0]?.d.resolve('first (late)');
    await settle();
    expect(r.value()).toBe('second');
    expect(r.status()).toBe('resolved');
  });

  it('goes idle when params return undefined', async () => {
    const id = signal<number | undefined>(undefined);
    const loader = vi.fn(() => Promise.resolve('x'));
    const r = resource({ params: () => id(), loader, defaultValue: 'none' });
    expect(r.status()).toBe('idle');
    expect(r.value()).toBe('none');
    expect(loader).not.toHaveBeenCalled();
    id.set(1);
    await settle();
    expect(r.value()).toBe('x');
    id.set(undefined);
    expect(r.status()).toBe('idle');
    expect(r.value()).toBe('none');
  });

  it('reports loader rejections', async () => {
    const failure = new Error('404');
    const r = resource({ loader: () => Promise.reject(failure), defaultValue: 0 });
    await settle();
    expect(r.status()).toBe('error');
    expect(r.error()).toBe(failure);
    expect(r.value()).toBe(0);
  });

  it('reports synchronous loader errors and params errors', () => {
    const r1 = resource({
      loader: () => {
        throw new Error('sync');
      },
    });
    expect(r1.status()).toBe('error');
    expect((r1.error() as Error).message).toBe('sync');

    const r2 = resource({
      params: (): number => {
        throw new Error('params');
      },
      loader: () => Promise.resolve(1),
    });
    expect(r2.status()).toBe('error');
    expect((r2.error() as Error).message).toBe('params');
  });

  it('clears the error when a new load starts', async () => {
    const id = signal(0);
    const r = resource({
      params: () => id(),
      loader: ({ params }) =>
        params === 0 ? Promise.reject(new Error('x')) : Promise.resolve(params),
    });
    await settle();
    expect(r.status()).toBe('error');
    id.set(1);
    expect(r.error()).toBeUndefined();
    await settle();
    expect(r.value()).toBe(1);
  });

  it('does not track signals read inside the loader', async () => {
    const insideLoader = signal(0);
    const loader = vi.fn(() => Promise.resolve(insideLoader()));
    resource({ loader });
    insideLoader.set(1);
    await settle();
    expect(loader).toHaveBeenCalledTimes(1);
  });

  describe('reload()', () => {
    it('keeps the current value and reports reloading', async () => {
      let n = 0;
      const r = resource({ loader: () => Promise.resolve(++n) });
      await settle();
      expect(r.reload()).toBe(true);
      expect(r.status()).toBe('reloading');
      expect(r.value()).toBe(1);
      await settle();
      expect(r.value()).toBe(2);
      expect(r.status()).toBe('resolved');
    });

    it('passes the previous status to the loader', async () => {
      const previous: ResourceStatus[] = [];
      const r = resource({
        loader: ({ previous: p }) => {
          previous.push(p.status);
          return Promise.resolve(1);
        },
      });
      await settle();
      r.reload();
      await settle();
      expect(previous).toEqual(['idle', 'resolved']);
    });

    it('is refused while loading or idle', async () => {
      const r = resource({ loader: () => Promise.resolve(1) });
      expect(r.reload()).toBe(false);
      await settle();
      const idle = resource({ params: () => undefined, loader: () => Promise.resolve(1) });
      expect(idle.reload()).toBe(false);
    });

    it('can recover from an error', async () => {
      let fail = true;
      const r = resource({
        loader: () => (fail ? Promise.reject(new Error('x')) : Promise.resolve('ok')),
      });
      await settle();
      fail = false;
      expect(r.reload()).toBe(true);
      await settle();
      expect(r.status()).toBe('resolved');
      expect(r.value()).toBe('ok');
    });
  });

  describe('local values', () => {
    it('set() overrides the value, aborts the load and ignores its result', async () => {
      const d = deferred<string>();
      let signalSeen: AbortSignal | undefined;
      const r = resource({
        loader: ({ abortSignal }) => {
          signalSeen = abortSignal;
          return d.promise;
        },
      });
      r.set('local');
      expect(r.status()).toBe('local');
      expect(r.value()).toBe('local');
      expect(signalSeen?.aborted).toBe(true);
      d.resolve('remote');
      await settle();
      expect(r.value()).toBe('local');
    });

    it('update() derives from the current value', async () => {
      const r = resource({ loader: () => Promise.resolve(10), defaultValue: 0 });
      await settle();
      r.update((v) => v + 1);
      expect(r.value()).toBe(11);
      expect(r.status()).toBe('local');
    });
  });

  describe('teardown', () => {
    it('destroy() aborts the load, ignores late results and stops reacting', async () => {
      const id = signal(1);
      const d = deferred<string>();
      let abortSignal: AbortSignal | undefined;
      const loader = vi.fn(({ abortSignal: s }: { abortSignal: AbortSignal }) => {
        abortSignal = s;
        return d.promise;
      });
      const r = resource({ params: () => id(), loader });
      r.destroy();
      expect(abortSignal?.aborted).toBe(true);
      d.resolve('late');
      await settle();
      expect(r.value()).toBeUndefined();
      id.set(2);
      expect(loader).toHaveBeenCalledTimes(1);
      expect(r.reload()).toBe(false);
    });

    it('is torn down with its owner scope', async () => {
      const owner = createOwner(null);
      const d = deferred<string>();
      let abortSignal: AbortSignal | undefined;
      const r = runWithOwner(owner, () =>
        resource({
          loader: ({ abortSignal: s }) => {
            abortSignal = s;
            return d.promise;
          },
        }),
      );
      disposeOwner(owner);
      expect(abortSignal?.aborted).toBe(true);
      d.resolve('late');
      await settle();
      expect(r.value()).toBeUndefined();
      // The unfinished load ends: not 'loading' forever.
      expect(r.status()).toBe('idle');
      expect(r.isLoading()).toBe(false);
      expect(r.reload()).toBe(false);
    });

    it('ends an unfinished load as idle when destroyed', () => {
      const r = resource({ loader: () => new Promise<string>(() => undefined) });
      expect(r.status()).toBe('loading');
      r.destroy();
      expect(r.status()).toBe('idle');
      expect(r.isLoading()).toBe(false);
    });
  });

  it('drives effects through its signals', async () => {
    const r = resource({ loader: () => Promise.resolve('done') });
    const statuses: ResourceStatus[] = [];
    effect(() => statuses.push(r.status()));
    await settle();
    expect(statuses).toEqual(['loading', 'resolved']);
  });
});

describe('resource initial value', () => {
  it('starts resolved from `initial` for the first params, then loads on changes', async () => {
    const id = signal(1);
    const calls: number[] = [];
    const r = resource({
      params: () => id(),
      initial: (p) => (p === 1 ? { value: 'seeded' } : undefined),
      loader: ({ params }) => {
        calls.push(params);
        return Promise.resolve(`loaded ${String(params)}`);
      },
    });
    expect([r.status(), r.value()]).toEqual(['resolved', 'seeded']);
    expect(calls).toEqual([]);
    id.set(2);
    expect(r.status()).toBe('loading');
    await Promise.resolve();
    await Promise.resolve();
    expect([r.status(), r.value()]).toEqual(['resolved', 'loaded 2']);
    expect(r.reload()).toBe(true);
    expect(calls).toEqual([2, 2]);
    r.destroy();
  });

  it('loads normally when `initial` returns undefined', () => {
    const r = resource({ initial: () => undefined, loader: () => Promise.resolve(1) });
    expect(r.status()).toBe('loading');
    r.destroy();
  });
});

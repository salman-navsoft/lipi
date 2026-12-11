/**
 * Micro-benchmarks for @lipi-js/reactivity. Run with `pnpm bench`.
 * These measure LIPI alone; they are not comparisons with other libraries.
 *
 * Each `test` groups related cases with `bench.compare`, which prints one
 * results table per group (Vitest 5 benchmarking API).
 */
import { test } from 'vitest';
// Imported by package name so the bench config resolves it to the built output.
import { batch, computed, effect, signal, type Signal } from '@lipi-js/reactivity';

let sink = 0;

test('signal', async ({ bench }) => {
  const s = signal(1);
  const unobserved = signal(0);
  const observed = signal(0);
  const ref = effect(() => {
    sink += observed();
  });
  let n = 0;

  await bench.compare(
    bench('read x1000 (untracked)', () => {
      for (let i = 0; i < 1000; i++) sink += s();
    }),
    bench('write x1000, no subscribers', () => {
      for (let i = 0; i < 1000; i++) unobserved.set(++n);
    }),
    bench('write x1000, one effect', () => {
      for (let i = 0; i < 1000; i++) observed.set(++n);
    }),
    bench('create 1000 signals', () => {
      for (let i = 0; i < 1000; i++) signal(i);
    }),
  );
  ref.destroy();
});

test('computed', async ({ bench }) => {
  let v = 0;

  const root = signal(0);
  let tail: Signal<number> = root;
  for (let i = 0; i < 100; i++) {
    const prev = tail;
    tail = computed(() => prev() + 1);
  }
  const chainEnd = tail;
  const refs = [effect(() => (sink += chainEnd()))];

  const wide = signal(0);
  const leaves = Array.from({ length: 1000 }, (_, i) => computed(() => wide() + i));
  for (const leaf of leaves) refs.push(effect(() => (sink += leaf())));

  const diamondRoot = signal(0);
  const branches = Array.from({ length: 100 }, (_, i) => computed(() => diamondRoot() * i));
  const join = computed(() => branches.reduce((sum, b) => sum + b(), 0));
  refs.push(effect(() => (sink += join())));

  const cutRoot = signal(0);
  const parity = computed(() => cutRoot() % 2);
  const behindCutoff = Array.from({ length: 1000 }, () => computed(() => parity()));
  for (const c of behindCutoff) refs.push(effect(() => (sink += c())));

  await bench.compare(
    bench('propagate through a 100-deep chain', () => {
      root.set(++v);
    }),
    bench('fan-out: 1 signal → 1000 computeds → 1000 effects', () => {
      wide.set(++v);
    }),
    bench('diamond: 100 branches joined', () => {
      diamondRoot.set(++v);
    }),
    bench('equality cut-off: 1000 dependants not recomputed', () => {
      cutRoot.set((v += 2));
    }),
    bench('create + first read of 1000 computeds', () => {
      const s = signal(1);
      for (let i = 0; i < 1000; i++) sink += computed(() => s() + i)();
    }),
  );
  for (const r of refs) r.destroy();
});

test('effect', async ({ bench }) => {
  const signals = Array.from({ length: 100 }, () => signal(0));
  const ref = effect(() => {
    for (const s of signals) sink += s();
  });
  let k = 0;

  await bench.compare(
    bench('create + destroy 1000 effects', () => {
      const s = signal(0);
      const refs = [];
      for (let i = 0; i < 1000; i++) refs.push(effect(() => (sink += s())));
      for (const r of refs) r.destroy();
    }),
    bench('batch: 100 writes, one effect run', () => {
      batch(() => {
        k++;
        for (const s of signals) s.set(k);
      });
    }),
  );
  ref.destroy();
});

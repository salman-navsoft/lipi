/**
 * Randomised differential test: builds random dependency graphs (with
 * conditional, i.e. dynamic, dependencies), applies random batched writes and
 * checks every computed and effect against a naive re-evaluation.
 */
import { describe, expect, it } from 'vitest';
import { batch, computed, effect, signal, type Signal, type WritableSignal } from './index.js';
import { subscriberCount } from './test-utils.js';

/** Small deterministic PRNG (mulberry32) so failures are reproducible. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface NodeSpec {
  /** Indices of earlier nodes. */
  deps: number[];
  /** If set, `deps[1..]` are only read when `deps[0]` is even (dynamic deps). */
  conditional: boolean;
  /** Collapse results to a few values to exercise equality cut-off. */
  modulo: number | null;
}

function evaluate(spec: NodeSpec, read: (i: number) => number): number {
  const [first, ...rest] = spec.deps;
  let sum = first === undefined ? 0 : read(first);
  if (!spec.conditional || sum % 2 === 0) for (const d of rest) sum += read(d);
  return spec.modulo === null ? sum : sum % spec.modulo;
}

function runScenario(seed: number): void {
  const rand = prng(seed);
  const int = (n: number) => Math.floor(rand() * n);

  const signalCount = 3 + int(4);
  const computedCount = 5 + int(15);
  const signals: WritableSignal<number>[] = [];
  const naiveSignals: number[] = [];
  for (let i = 0; i < signalCount; i++) {
    signals.push(signal(i));
    naiveSignals.push(i);
  }

  const specs: NodeSpec[] = [];
  const nodes: Signal<number>[] = [...signals];
  for (let i = 0; i < computedCount; i++) {
    const available = signalCount + i;
    const deps = Array.from({ length: 1 + int(3) }, () => int(available));
    const spec: NodeSpec = {
      deps,
      conditional: rand() < 0.4,
      modulo: rand() < 0.3 ? 2 + int(3) : null,
    };
    specs.push(spec);
    nodes.push(computed(() => evaluate(spec, (d) => (nodes[d] as Signal<number>)())));
  }

  const naive = (i: number): number =>
    i < signalCount
      ? (naiveSignals[i] as number)
      : evaluate(specs[i - signalCount] as NodeSpec, naive);

  // Effects observe a random subset of nodes.
  const observed: { index: number; last: number; runs: number }[] = [];
  const refs = [];
  for (let i = 0; i < 1 + int(6); i++) {
    const entry = { index: int(nodes.length), last: NaN, runs: 0 };
    observed.push(entry);
    refs.push(
      effect(() => {
        entry.last = (nodes[entry.index] as Signal<number>)();
        entry.runs++;
      }),
    );
  }

  for (let step = 0; step < 40; step++) {
    for (const e of observed) e.runs = 0;
    batch(() => {
      for (let w = 0; w < 1 + int(3); w++) {
        const i = int(signalCount);
        const value = int(10);
        (signals[i] as WritableSignal<number>).set(value);
        naiveSignals[i] = value;
      }
    });
    for (const e of observed) {
      expect(e.last, `seed ${seed} step ${step} effect on node ${e.index}`).toBe(naive(e.index));
      expect(e.runs, `seed ${seed}: effect ran more than once per batch`).toBeLessThanOrEqual(1);
    }
    // Also read random nodes directly (exercises the unobserved/polling path).
    for (let k = 0; k < 5; k++) {
      const i = int(nodes.length);
      expect((nodes[i] as Signal<number>)(), `seed ${seed} step ${step} node ${i}`).toBe(naive(i));
    }
  }

  for (const ref of refs) ref.destroy();
  for (const s of signals) expect(subscriberCount(s), `seed ${seed}: leaked subscription`).toBe(0);
}

describe('randomised graphs', () => {
  it('match a naive re-evaluation and release all subscriptions', () => {
    for (let seed = 1; seed <= 300; seed++) runScenario(seed);
  });
});

/** Summary statistics for benchmark samples. */

export interface Summary {
  readonly n: number;
  readonly median: number;
  readonly mean: number;
  readonly stddev: number;
  readonly min: number;
  readonly max: number;
  /** Half-width of the 95% confidence interval of the mean (Student's t). */
  readonly ci95: number;
}

/** Two-sided 95% critical values of Student's t distribution, by degrees of freedom. */
const T_95: readonly (readonly [df: number, t: number])[] = [
  [1, 12.706],
  [2, 4.303],
  [3, 3.182],
  [4, 2.776],
  [5, 2.571],
  [6, 2.447],
  [7, 2.365],
  [8, 2.306],
  [9, 2.262],
  [10, 2.228],
  [11, 2.201],
  [12, 2.179],
  [13, 2.16],
  [14, 2.145],
  [15, 2.131],
  [16, 2.12],
  [17, 2.11],
  [18, 2.101],
  [19, 2.093],
  [20, 2.086],
  [21, 2.08],
  [22, 2.074],
  [23, 2.069],
  [24, 2.064],
  [25, 2.06],
  [26, 2.056],
  [27, 2.052],
  [28, 2.048],
  [29, 2.045],
  [30, 2.042],
  [40, 2.021],
  [60, 2.0],
  [120, 1.98],
];

/**
 * The t critical value for `df` degrees of freedom. Between table rows the
 * value of the next lower row is used, which is the larger (conservative) one.
 */
export function tCritical95(df: number): number {
  if (df < 1) return Number.NaN;
  let value = 1.96;
  for (const [rowDf, t] of T_95) {
    if (rowDf <= df) value = t;
    else return value;
  }
  return df > 120 ? 1.96 : value;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

export function summarize(values: readonly number[]): Summary {
  const n = values.length;
  if (n === 0) {
    return {
      n,
      median: Number.NaN,
      mean: Number.NaN,
      stddev: Number.NaN,
      min: Number.NaN,
      max: Number.NaN,
      ci95: Number.NaN,
    };
  }
  const mean = values.reduce((sum, v) => sum + v, 0) / n;
  const variance = n > 1 ? values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (n - 1) : 0;
  const stddev = Math.sqrt(variance);
  return {
    n,
    median: median(values),
    mean,
    stddev,
    min: Math.min(...values),
    max: Math.max(...values),
    ci95: n > 1 ? (tCritical95(n - 1) * stddev) / Math.sqrt(n) : Number.NaN,
  };
}

/**
 * Fisher–Yates shuffle with a seeded generator (mulberry32), so the run
 * order is random but can be reproduced from the recorded seed.
 */
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  let state = seed | 0;
  const next = (): number => {
    state = (state + 0x6d2b_79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

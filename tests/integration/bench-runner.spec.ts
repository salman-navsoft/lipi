/**
 * The cross-framework benchmark runner (benchmarks/frameworks): statistics,
 * trace parsing, the static server's path checks, report generation, and an
 * end-to-end `--check` of the benchmark apps in Chrome.
 */
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { generateReport } from '../../benchmarks/frameworks/runner/report.ts';
import type { Results } from '../../benchmarks/frameworks/runner/results.ts';
import {
  resolveRequestPath,
  startStaticServer,
} from '../../benchmarks/frameworks/runner/server.ts';
import {
  median,
  seededShuffle,
  summarize,
  tCritical95,
} from '../../benchmarks/frameworks/runner/stats.ts';
import {
  measureClick,
  TraceError,
  type TraceEvent,
} from '../../benchmarks/frameworks/runner/trace.ts';
import { REPO_ROOT } from '../../tools/scripts/workspace.ts';

const run = promisify(execFile);

describe('stats', () => {
  it('computes median, mean, sample stddev and the t-based 95% CI', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    const s = summarize([2, 4, 4, 4, 5, 5, 7, 9]);
    expect(s.mean).toBe(5);
    expect(s.stddev).toBeCloseTo(2.138, 3); // sample (n - 1) standard deviation
    expect(s.ci95).toBeCloseTo((2.365 * s.stddev) / Math.sqrt(8), 6); // t(7) = 2.365
    expect(summarize([5]).ci95).toBeNaN();
    expect(summarize([]).median).toBeNaN();
  });

  it('uses the conservative t value between table rows', () => {
    expect(tCritical95(1)).toBe(12.706);
    expect(tCritical95(35)).toBe(2.042); // between 30 and 40: the df=30 value
    expect(tCritical95(120)).toBe(1.98);
    expect(tCritical95(500)).toBe(1.96);
  });

  it('shuffles reproducibly from a seed', () => {
    const items = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(seededShuffle(items, 42)).toEqual(seededShuffle(items, 42));
    expect([...seededShuffle(items, 42)].sort()).toEqual(items);
    const orders = new Set(Array.from({ length: 20 }, (_, i) => seededShuffle(items, i).join('')));
    expect(orders.size).toBeGreaterThan(10);
  });
});

describe('trace', () => {
  const click: TraceEvent = {
    name: 'EventDispatch',
    ph: 'X',
    ts: 1_000_000,
    dur: 4_000,
    pid: 1,
    tid: 7,
    args: { data: { type: 'click' } },
  };
  const paint = (ts: number, dur: number, tid = 7): TraceEvent => ({
    name: 'Paint',
    ph: 'X',
    ts,
    dur,
    pid: 1,
    tid,
  });

  it('measures from the click to the end of the last main-thread paint after it', () => {
    const events = [paint(900_000, 1_000), click, paint(1_010_000, 2_000), paint(1_030_000, 500)];
    expect(measureClick(events)).toEqual({ total: 30.5, script: 4 });
  });

  it('ignores paints of other threads and events that are not clicks', () => {
    const mousedown = { ...click, args: { data: { type: 'mousedown' } } };
    const events = [mousedown, click, paint(1_010_000, 1_000), paint(1_090_000, 1_000, 99)];
    expect(measureClick(events).total).toBe(11);
  });

  it('rejects traces without exactly one click or without a paint', () => {
    expect(() => measureClick([paint(1, 1)])).toThrow(TraceError);
    expect(() => measureClick([click, click, paint(1_010_000, 1)])).toThrow(/exactly one click/);
    expect(() => measureClick([click])).toThrow(/No paint/);
  });
});

describe('static server', () => {
  const roots = new Map([['lipi', '/srv/apps/lipi/dist']]);

  it('maps app paths into the app root', () => {
    expect(resolveRequestPath('/lipi/', roots)).toBe('/srv/apps/lipi/dist/index.html');
    expect(resolveRequestPath('/lipi', roots)).toBe('/srv/apps/lipi/dist/index.html');
    expect(resolveRequestPath('/lipi/assets/index-1.js', roots)).toBe(
      '/srv/apps/lipi/dist/assets/index-1.js',
    );
  });

  it('rejects traversal, unknown apps, NUL bytes and backslashes', () => {
    for (const path of [
      '/lipi/../../secret',
      '/lipi/%2e%2e/%2e%2e/secret',
      '/lipi/assets/..%2f..%2f..%2fetc/passwd',
      '/lipi%2f..%2f..%2fetc/passwd',
      '/other/index.html',
      '/lipi/a%00.js',
      '/lipi/..%5c..%5csecret',
      '/lipi/%E0%A4%A',
      '/',
    ]) {
      expect(resolveRequestPath(path, roots), path).toBeNull();
    }
  });

  it('serves files over HTTP and answers 404/405 otherwise', async () => {
    const dir = join(REPO_ROOT, 'benchmarks/frameworks/shared');
    const server = await startStaticServer(new Map([['shared', dir]]));
    try {
      const ok = await fetch(`${server.origin}/shared/bench.css`);
      expect(ok.status).toBe(200);
      expect(ok.headers.get('content-type')).toContain('text/css');
      expect(await ok.text()).toContain('.jumbotron');
      expect((await fetch(`${server.origin}/shared/../runner/run.ts`)).status).toBe(404);
      expect((await fetch(`${server.origin}/shared/%2e%2e/runner/run.ts`)).status).toBe(404);
      expect((await fetch(`${server.origin}/shared/missing.css`)).status).toBe(404);
      expect((await fetch(`${server.origin}/shared/bench.css`, { method: 'POST' })).status).toBe(
        405,
      );
    } finally {
      await server.close();
    }
  });
});

describe('report', () => {
  const results: Results = {
    schema: 1,
    startedAt: '2026-12-10T10:00:00.000Z',
    finishedAt: '2026-12-10T10:30:00.000Z',
    command: 'pnpm bench:frameworks --runs 3',
    settings: {
      runs: 3,
      warmups: 5,
      cpuThrottling: 4,
      seed: 7,
      headless: true,
      viewport: '1280×800',
    },
    environment: {
      os: 'Linux 7.0.0',
      cpu: 'Test CPU',
      cpuCount: 8,
      memoryGiB: 16,
      node: 'v22.23.2',
      chrome: '156.0.0.0',
      loadAverage: [0.5, 0.75],
    },
    frameworks: [
      { id: 'vanilla', name: 'Vanilla JS', version: '—' },
      { id: 'lipi', name: 'LIPI', version: '0.0.0 (workspace)' },
    ],
    operations: [{ id: 'swap', label: 'swap rows', description: 'Swap rows 2 and 999 of 1,000.' }],
    samples: {
      swap: {
        vanilla: { total: [10, 12, 14], script: [1, 1, 1] },
        lipi: { total: [20, 22, 24], script: [3, 3, 3] },
      },
    },
    memory: {
      vanilla: { ready: [2 ** 20], run1k: [2 ** 21], cycles: [2 ** 20] },
      lipi: { ready: [2 ** 20], run1k: [3 * 2 ** 20], cycles: [2 ** 20] },
    },
    startup: { vanilla: [100, 110, 120], lipi: [130, 140, 150] },
    bundle: {
      vanilla: { files: 1, raw: 2048, gzip: 1024, brotli: 512 },
      lipi: { files: 1, raw: 40_960, gzip: 13_824, brotli: 12_288 },
    },
    failures: [{ framework: 'lipi', operation: 'select', message: 'Timeout | 60000ms' }],
  };

  it('derives every number from the samples', () => {
    const report = generateReport(results);
    expect(report).toContain('| Command | `pnpm bench:frameworks --runs 3` |');
    expect(report).toContain('Chrome 156.0.0.0 (headless)');
    expect(report).toContain('| Load average (1 min), start / end | 0.50 / 0.75 |');
    // median 12, mean 12, sd 2, t(2) = 4.303 → CI 4.303 * 2 / sqrt(3) = 4.97
    expect(report).toContain('| 12.0 (12.0 ± 5.0) | 22.0 (22.0 ± 5.0) |');
    expect(report).toContain('| swap rows | 1.00 | 1.83 |'); // 22 / 12
    expect(report).toContain('| Geometric mean | 1.00 | 1.83 |');
    expect(report).toContain('| After creating 1,000 rows | 2.00 | 3.00 |');
    expect(report).toContain('| gzip (level 9) | 1.0 | 13.5 |');
    expect(report).toContain('| lipi | select | Timeout \\| 60000ms |');
  });

  it('makes no comparative claims in prose', () => {
    const prose = generateReport(results)
      .split('\n')
      .filter((line) => !line.startsWith('|'))
      .join('\n');
    expect(prose).not.toMatch(/\b(faster|slower|fastest|beats|outperform)/i);
  });
});

describe('benchmark apps', () => {
  it('render the expected result for every operation (--check)', async () => {
    const env = { ...process.env, NODE_ENV: 'production' };
    await run('pnpm', ['--filter', './benchmarks/frameworks/apps/*', 'build'], {
      cwd: REPO_ROOT,
      env,
    });
    const { stderr } = await run(
      'node',
      ['benchmarks/frameworks/runner/run.ts', '--check', '--frameworks', 'vanilla,lipi'],
      { cwd: REPO_ROOT, env },
    );
    expect(stderr).toContain('Check passed: 9 operations × 2 frameworks.');
  }, 240_000);
});

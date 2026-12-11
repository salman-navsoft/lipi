/**
 * Cross-framework benchmark runner (STEP 15).
 *
 *   pnpm bench:frameworks [--runs 15] [--warmups 5] [--throttle 4]
 *                         [--frameworks lipi,vanilla] [--operations create1k,…]
 *                         [--seed 1234] [--check]
 *
 * The apps must be built first (`pnpm bench:frameworks` does that). Results
 * go to results/results.json, and PERFORMANCE.md is generated from them.
 * `--check` runs every operation once per framework without throttling or
 * tracing, to verify the implementations, and writes nothing.
 */
import { randomInt } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { cpus, loadavg, release, totalmem, type as osType } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, constants as zlib, gzipSync } from 'node:zlib';
import { chromium, type Browser, type CDPSession, type Page } from 'playwright';
import {
  appDir,
  availableFrameworks,
  frameworkVersion,
  RESULTS_DIR,
  type Framework,
} from './frameworks.ts';
import { OPERATIONS, perform, type Operation } from './operations.ts';
import { writeReport } from './report.ts';
import { startStaticServer } from './server.ts';
import { seededShuffle } from './stats.ts';
import { measureClick, parseTrace } from './trace.ts';
import type { BundleSize, MemorySamples, Results, Failure } from './results.ts';

interface Options {
  runs: number;
  warmups: number;
  throttle: number;
  seed: number;
  frameworks: Framework[];
  operations: Operation[];
  check: boolean;
}

function parseOptions(argv: readonly string[]): Options {
  const values = new Map<string, string>();
  let check = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === '--') continue;
    if (arg === '--check') {
      check = true;
      continue;
    }
    const value = argv[i + 1];
    if (!arg.startsWith('--') || value === undefined)
      throw new Error(`Unexpected argument: ${arg}`);
    values.set(arg.slice(2), value);
    i++;
  }
  const known = new Set(['runs', 'warmups', 'throttle', 'seed', 'frameworks', 'operations']);
  for (const key of values.keys()) {
    if (!known.has(key)) throw new Error(`Unknown option --${key}`);
  }
  const int = (key: string, fallback: number, min: number): number => {
    const raw = values.get(key);
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min) throw new Error(`--${key} must be an integer >= ${min}`);
    return n;
  };
  const pick = <T extends { id: string }>(key: string, all: readonly T[]): T[] => {
    const raw = values.get(key);
    if (raw === undefined) return [...all];
    return raw.split(',').map((id) => {
      const found = all.find((item) => item.id === id);
      if (found === undefined) {
        throw new Error(`Unknown ${key} "${id}". Known: ${all.map((i) => i.id).join(', ')}`);
      }
      return found;
    });
  };
  return {
    runs: check ? 1 : int('runs', 15, 1),
    warmups: check ? 0 : int('warmups', 5, 0),
    throttle: check ? 1 : int('throttle', 4, 1),
    seed: int('seed', randomInt(1, 2 ** 31 - 1), 0),
    frameworks: pick('frameworks', availableFrameworks()),
    operations: pick('operations', OPERATIONS),
    check,
  };
}

const log = (message: string): void => {
  process.stderr.write(`${message}\n`);
};

async function openApp(browser: Browser, origin: string, framework: Framework) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await page.goto(`${origin}/${framework.id}/`);
  await page.waitForSelector('#run');
  return { page, cdp, close: () => context.close() };
}

async function nextPaint(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            done();
          });
        });
      }),
  );
}

/** One measured sample: fresh page, prepare, then trace a single click. */
async function sample(
  browser: Browser,
  origin: string,
  framework: Framework,
  operation: Operation,
  options: Options,
): Promise<{ total: number; script: number }> {
  const app = await openApp(browser, origin, framework);
  try {
    await operation.prepare(app.page, options.warmups);
    const step = await operation.step(app.page);
    if (options.check) {
      await perform(app.page, step);
      return { total: 0, script: 0 };
    }
    await app.cdp.send('HeapProfiler.collectGarbage');
    await nextPaint(app.page);
    await app.cdp.send('Emulation.setCPUThrottlingRate', { rate: options.throttle });
    await browser.startTracing(app.page, {
      categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'],
    });
    await perform(app.page, step);
    await nextPaint(app.page);
    await app.page.waitForTimeout(100);
    const trace = await browser.stopTracing();
    await app.cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    return measureClick(parseTrace(trace.toString('utf8')));
  } finally {
    await app.close();
  }
}

async function heapUsed(cdp: CDPSession): Promise<number> {
  await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  return usedSize;
}

/** JS heap after load, after creating 1,000 rows, and after 5 create/clear cycles. */
async function memory(browser: Browser, origin: string, framework: Framework) {
  const app = await openApp(browser, origin, framework);
  try {
    const ready = await heapUsed(app.cdp);
    await perform(app.page, { target: '#run', expect: { count: 1000 } });
    const run1k = await heapUsed(app.cdp);
    for (let i = 0; i < 5; i++) {
      await perform(app.page, { target: '#clear', expect: { count: 0 } });
      await perform(app.page, { target: '#run', expect: { count: 1000 } });
    }
    await perform(app.page, { target: '#clear', expect: { count: 0 } });
    const cycles = await heapUsed(app.cdp);
    return { ready, run1k, cycles };
  } finally {
    await app.close();
  }
}

/** First contentful paint of a cold load (the app renders all content). */
async function startup(
  browser: Browser,
  origin: string,
  framework: Framework,
  throttle: number,
): Promise<number> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
    await page.goto(`${origin}/${framework.id}/`);
    await page.waitForSelector('#run');
    return await page.evaluate(
      () =>
        new Promise<number>((done) => {
          const read = (): void => {
            const entry = performance.getEntriesByName('first-contentful-paint')[0];
            if (entry === undefined) requestAnimationFrame(read);
            else done(entry.startTime);
          };
          read();
        }),
    );
  } finally {
    await context.close();
  }
}

/** JavaScript shipped by the production build (CSS is the same shared file for every app). */
function bundleSize(framework: Framework): BundleSize {
  const dist = join(appDir(framework), 'dist');
  let raw = 0;
  let gzip = 0;
  let brotli = 0;
  let files = 0;
  for (const name of readdirSync(dist, { recursive: true, encoding: 'utf8' })) {
    if (!name.endsWith('.js')) continue;
    const body = readFileSync(join(dist, name));
    files++;
    raw += body.length;
    gzip += gzipSync(body, { level: 9 }).length;
    brotli += brotliCompressSync(body, {
      params: { [zlib.BROTLI_PARAM_QUALITY]: zlib.BROTLI_MAX_QUALITY },
    }).length;
  }
  return { files, raw, gzip, brotli };
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  const { frameworks, operations, runs } = options;
  if (frameworks.length === 0) throw new Error('No benchmark apps found.');
  const server = await startStaticServer(
    new Map(frameworks.map((f) => [f.id, join(appDir(f), 'dist')])),
  );
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const failures: Failure[] = [];
  const samples: Results['samples'] = {};
  const startedAt = new Date().toISOString();
  const loadAtStart = loadavg()[0] ?? 0;
  try {
    for (const [opIndex, operation] of operations.entries()) {
      const perFramework: Results['samples'][string] = {};
      samples[operation.id] = perFramework;
      for (let run = 0; run < runs; run++) {
        const order = seededShuffle(frameworks, options.seed + opIndex * 10_007 + run);
        for (const framework of order) {
          const slot = (perFramework[framework.id] ??= { total: [], script: [] });
          try {
            const result = await sample(browser, server.origin, framework, operation, options);
            slot.total.push(result.total);
            slot.script.push(result.script);
          } catch (error) {
            const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
            failures.push({
              framework: framework.id,
              operation: operation.id,
              message: message ?? '',
            });
            log(`  FAILED ${framework.id} ${operation.id}: ${message ?? ''}`);
          }
        }
      }
      log(`${operation.id}: ${runs} run(s) × ${frameworks.length} framework(s)`);
    }

    if (options.check) {
      log(
        failures.length === 0
          ? `Check passed: ${operations.length} operations × ${frameworks.length} frameworks.`
          : `Check failed: ${failures.length} failure(s).`,
      );
      process.exitCode = failures.length === 0 ? 0 : 1;
      return;
    }

    const memorySamples: Record<string, MemorySamples> = {};
    const startupSamples: Record<string, number[]> = {};
    for (let run = 0; run < runs; run++) {
      for (const framework of seededShuffle(frameworks, options.seed - run - 1)) {
        const m = (memorySamples[framework.id] ??= { ready: [], run1k: [], cycles: [] });
        const s = (startupSamples[framework.id] ??= []);
        try {
          const result = await memory(browser, server.origin, framework);
          m.ready.push(result.ready);
          m.run1k.push(result.run1k);
          m.cycles.push(result.cycles);
          s.push(await startup(browser, server.origin, framework, options.throttle));
        } catch (error) {
          const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
          failures.push({
            framework: framework.id,
            operation: 'memory/startup',
            message: message ?? '',
          });
        }
      }
    }
    log('memory and startup: done');

    const results: Results = {
      schema: 1,
      startedAt,
      finishedAt: new Date().toISOString(),
      command: ['pnpm bench:frameworks', ...process.argv.slice(2)].join(' '),
      settings: {
        runs,
        warmups: options.warmups,
        cpuThrottling: options.throttle,
        seed: options.seed,
        headless: true,
        viewport: '1280×800',
      },
      environment: {
        os: `${osType()} ${release()}`,
        cpu: cpus()[0]?.model.trim() ?? 'unknown',
        cpuCount: cpus().length,
        memoryGiB: Math.round((totalmem() / 2 ** 30) * 10) / 10,
        node: process.version,
        chrome: browser.version(),
        loadAverage: [loadAtStart, loadavg()[0] ?? 0],
      },
      frameworks: frameworks.map((f) => ({ id: f.id, name: f.name, version: frameworkVersion(f) })),
      operations: operations.map((o) => ({ id: o.id, label: o.label, description: o.description })),
      samples,
      memory: memorySamples,
      startup: startupSamples,
      bundle: Object.fromEntries(frameworks.map((f) => [f.id, bundleSize(f)])),
      failures,
    };
    mkdirSync(RESULTS_DIR, { recursive: true });
    const file = join(RESULTS_DIR, 'results.json');
    writeFileSync(file, `${JSON.stringify(results, null, 2)}\n`);
    log(`Wrote ${file}`);
    log(`Wrote ${writeReport(results)}`);
  } finally {
    await browser.close();
    await server.close();
  }
}

await main();

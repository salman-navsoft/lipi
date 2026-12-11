import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { checkBudgets } from '../budgets.js';
import { typeCheck } from './check.js';
import { loadConfig } from '../config.js';
import { findProjectRoot, type Command } from '../context.js';
import { formatBytes, importVite, initialFiles, outputFiles, type OutputFile } from '../vite.js';

function table(files: readonly OutputFile[], initial: ReadonlySet<string>): string {
  const rows = [...files]
    .sort(
      (a, b) => Number(initial.has(b.fileName)) - Number(initial.has(a.fileName)) || b.raw - a.raw,
    )
    .map((f) => [
      f.fileName,
      initial.has(f.fileName)
        ? 'initial'
        : f.isDynamicEntry
          ? 'lazy'
          : f.kind === 'other'
            ? ''
            : 'shared',
      formatBytes(f.raw),
      formatBytes(f.gzip),
    ]);
  const head = ['File', 'Loaded', 'Raw', 'Gzip'];
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (cells: readonly string[]): string =>
    cells
      .map((c, i) => (i >= 2 ? c.padStart(widths[i] ?? 0) : c.padEnd(widths[i] ?? 0)))
      .join('  ');
  return [line(head), ...rows.map(line)].join('\n');
}

export const buildCommand: Command = {
  name: 'build',
  summary: 'Production build into dist/, with a size report and budget checks',
  usage: 'lipi build [options]',
  options: {
    'out-dir': { type: 'string', description: "Output directory (default: Vite's, usually dist)" },
    sourcemap: { type: 'boolean', description: 'Write source maps' },
    'no-budgets': { type: 'boolean', description: 'Skip the budget checks' },
    'no-type-check': {
      type: 'boolean',
      description: 'Skip type-checking the code and templates (tsconfig.json) before building',
    },
    ssr: {
      type: 'string',
      description: 'Server entry (e.g. src/main.server.ts): build dist/client and dist/server',
    },
  },
  async run({ options }, ctx) {
    const root = findProjectRoot(ctx.cwd);
    const config = await loadConfig(root);
    const project = join(root, 'tsconfig.json');
    if (options['noTypeCheck'] !== true && existsSync(project)) {
      // Template syntax errors are reported by the build itself.
      const errors = await typeCheck(root, project, ctx, false);
      if (errors > 0) {
        ctx.io.err('Build stopped: fix the type errors above (or pass --no-type-check).\n');
        return 1;
      }
    }
    const vite = await importVite(root);
    const ssrEntry = options['ssr'] as string | undefined;
    const outDir = (options['outDir'] as string | undefined) ?? 'dist';
    const build: Record<string, unknown> = {};
    if (ssrEntry !== undefined) build['outDir'] = `${outDir}/client`;
    else if (options['outDir'] !== undefined) build['outDir'] = outDir;
    if (options['sourcemap'] === true) build['sourcemap'] = true;
    const result = await vite.build({ root, logLevel: 'warn', build });
    if (ssrEntry !== undefined) {
      await vite.build({
        root,
        logLevel: 'warn',
        build: {
          ssr: ssrEntry,
          outDir: `${outDir}/server`,
          copyPublicDir: false,
          sourcemap: options['sourcemap'] === true,
        },
      });
    }
    const files = outputFiles(result).filter((f) => !f.fileName.endsWith('.map'));
    const initial = new Set(initialFiles(files).map((f) => f.fileName));
    ctx.io.out(
      `Built ${relative(ctx.cwd, root) || '.'} with Vite ${vite.version}:\n\n${table(files, initial)}\n`,
    );
    const initialSize = files
      .filter((f) => initial.has(f.fileName))
      .reduce((s, f) => s + f.gzip, 0);
    ctx.io.out(`\nInitial load: ${formatBytes(initialSize)} gzip.\n`);
    if (ssrEntry !== undefined)
      ctx.io.out(`Server bundle: ${outDir}/server (entry ${ssrEntry}).\n`);
    if (options['noBudgets'] === true || (config.budgets ?? []).length === 0) return 0;
    const results = checkBudgets(config.budgets ?? [], files);
    let failed = false;
    for (const r of results) {
      if (r.level === 'error') {
        failed = true;
        ctx.io.err(`Budget error: ${r.message}\n`);
      } else if (r.level === 'warning') {
        ctx.io.err(`Budget warning: ${r.message}\n`);
      }
    }
    if (failed) {
      ctx.io.err('Build failed: over budget (see lipi.config.ts).\n');
      return 1;
    }
    ctx.io.out(
      `Budgets: ${String(results.filter((r) => r.level === 'ok').length)} of ${String(results.length)} within limits.\n`,
    );
    return 0;
  },
};

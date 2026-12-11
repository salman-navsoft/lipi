import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, parse, relative } from 'node:path';
import { findProjectRoot, type Command } from '../context.js';
import { formatBytes, importVite, outputFiles } from '../vite.js';

interface PackageInfo {
  readonly name: string;
  readonly version: string;
  readonly dir: string;
}

/** The package a module file belongs to (nearest package.json with a name). */
function packageOf(file: string, cache: Map<string, PackageInfo | null>): PackageInfo | null {
  for (let dir = dirname(file); dir !== parse(dir).root; dir = dirname(dir)) {
    const cached = cache.get(dir);
    if (cached !== undefined) return cached;
    const manifest = join(dir, 'package.json');
    if (existsSync(manifest)) {
      const m = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string; version?: string };
      const info = m.name ? { name: m.name, version: m.version ?? '?', dir } : null;
      cache.set(dir, info);
      if (info) return info;
    }
  }
  return null;
}

export interface Analysis {
  readonly chunks: {
    readonly file: string;
    readonly raw: number;
    readonly gzip: number;
    readonly modules: { readonly id: string; readonly bytes: number }[];
  }[];
  readonly packages: {
    readonly name: string;
    readonly bytes: number;
    readonly versions: string[];
  }[];
  /** Packages bundled from more than one location (often different versions). */
  readonly duplicates: {
    readonly name: string;
    readonly copies: { version: string; dir: string }[];
  }[];
}

export const analyzeCommand: Command = {
  name: 'analyze',
  summary: 'Build and show what takes space: largest modules and packages, duplicates',
  usage: 'lipi analyze [options]',
  options: {
    json: { type: 'boolean', description: 'Print the analysis as JSON' },
    top: { type: 'number', description: 'Modules listed per chunk (default: 10)' },
  },
  async run({ options }, ctx) {
    const root = findProjectRoot(ctx.cwd);
    const vite = await importVite(root);
    const result = await vite.build({ root, logLevel: 'warn', build: { write: false } });
    const files = outputFiles(result).filter((f) => f.kind === 'script');
    const cache = new Map<string, PackageInfo | null>();
    const ownName = (
      JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { name?: string }
    ).name;
    const packageBytes = new Map<string, number>();
    const copies = new Map<string, Map<string, string>>();
    const display = (id: string): string =>
      id.startsWith(root) ? relative(root, id) : id.replace(/^\0/, '');
    const analysis: Analysis = {
      chunks: files.map((f) => ({
        file: f.fileName,
        raw: f.raw,
        gzip: f.gzip,
        modules: Object.entries(f.modules)
          .map(([id, bytes]) => {
            const pkg = id.startsWith('\0') ? null : packageOf(id.split('?')[0] ?? id, cache);
            const key = pkg === null || pkg.name === ownName ? '(app)' : pkg.name;
            packageBytes.set(key, (packageBytes.get(key) ?? 0) + bytes);
            if (pkg !== null && pkg.name !== ownName) {
              const byDir = copies.get(pkg.name) ?? new Map<string, string>();
              byDir.set(pkg.dir, pkg.version);
              copies.set(pkg.name, byDir);
            }
            return { id: display(id), bytes };
          })
          .sort((a, b) => b.bytes - a.bytes),
      })),
      packages: [...packageBytes]
        .map(([name, bytes]) => ({
          name,
          bytes,
          versions: [...new Set(copies.get(name)?.values() ?? [])],
        }))
        .sort((a, b) => b.bytes - a.bytes),
      duplicates: [...copies]
        .filter(([, dirs]) => dirs.size > 1)
        .map(([name, dirs]) => ({
          name,
          copies: [...dirs].map(([dir, version]) => ({ dir, version })),
        })),
    };
    if (options['json'] === true) {
      ctx.io.out(JSON.stringify(analysis, null, 2) + '\n');
      return 0;
    }
    const top = (options['top'] as number | undefined) ?? 10;
    for (const c of analysis.chunks) {
      ctx.io.out(`\n${c.file}  (${formatBytes(c.raw)}, ${formatBytes(c.gzip)} gzip)\n`);
      for (const m of c.modules.slice(0, top))
        ctx.io.out(`  ${formatBytes(m.bytes).padStart(10)}  ${m.id}\n`);
      if (c.modules.length > top)
        ctx.io.out(`  … ${String(c.modules.length - top)} more modules\n`);
    }
    ctx.io.out('\nBy package (rendered bytes, before minification of the whole chunk):\n');
    for (const p of analysis.packages)
      ctx.io.out(`  ${formatBytes(p.bytes).padStart(10)}  ${p.name}\n`);
    if (analysis.duplicates.length > 0) {
      ctx.io.out('\nDuplicated packages:\n');
      for (const d of analysis.duplicates)
        ctx.io.out(
          `  ${d.name}: ${d.copies.map((c) => `${c.version} (${relative(root, c.dir)})`).join(', ')}\n`,
        );
    } else {
      ctx.io.out('\nNo duplicated packages.\n');
    }
    return 0;
  },
};

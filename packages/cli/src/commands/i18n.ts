import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { UsageError } from '../args.js';
import { findProjectRoot, type Command } from '../context.js';
import { writeFiles } from '../files.js';

/** `'key' | translate` (also with arguments) in templates. */
const PIPE = /(['"])((?:(?!\1)[^\\\n])+)\1\s*\|\s*translate\b/g;
/** `t('key'…)` / `i18n.t("key"…)` in code. */
const CALL = /(?:^|[^\w$])t\(\s*(['"])((?:(?!\1)[^\\\n])+)\1/g;

/** Literal translation keys in a source file (dynamic keys can't be found). */
export function findKeys(text: string): string[] {
  const keys = new Set<string>();
  for (const re of [PIPE, CALL]) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m !== null; m = re.exec(text)) keys.add(m[2] as string);
  }
  return [...keys];
}

function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter(
      (f) => /\.(ts|html)$/.test(f) && !/\.(spec|test)\.ts$/.test(f) && !f.includes('node_modules'),
    )
    .map((f) => join(dir, f));
}

function flatten(
  value: unknown,
  prefix = '',
  out = new Map<string, string>(),
): Map<string, string> {
  if (typeof value !== 'object' || value === null) return out;
  for (const [k, v] of Object.entries(value)) {
    const key = prefix === '' ? k : `${prefix}.${k}`;
    if (typeof v === 'string') out.set(key, v);
    else flatten(v, key, out);
  }
  return out;
}

export const i18nCommand: Command = {
  name: 'i18n',
  summary: 'Translation tools: `lipi i18n extract` collects keys into a catalog',
  usage: 'lipi i18n extract [options]',
  options: {
    src: { type: 'string', description: 'Directory to scan (default: src)' },
    out: { type: 'string', description: 'Catalog to update (default: src/i18n/en.json)' },
    'dry-run': { type: 'boolean', description: 'Report without writing' },
  },
  run({ positionals, options }, ctx) {
    if (positionals[0] !== 'extract' || positionals.length > 1) {
      throw new UsageError(`Usage: ${this.usage}`);
    }
    const root = findProjectRoot(ctx.cwd);
    const src = resolve(root, (options['src'] as string | undefined) ?? 'src');
    const out = resolve(root, (options['out'] as string | undefined) ?? 'src/i18n/en.json');
    const found = new Map<string, string[]>();
    for (const file of sourceFiles(src)) {
      for (const key of findKeys(readFileSync(file, 'utf8'))) {
        found.set(key, [...(found.get(key) ?? []), relative(root, file)]);
      }
    }
    const existing = existsSync(out)
      ? flatten(JSON.parse(readFileSync(out, 'utf8')) as unknown)
      : new Map<string, string>();
    const added = [...found.keys()].filter((k) => !existing.has(k)).sort();
    const unused = [...existing.keys()].filter((k) => !found.has(k)).sort();
    const merged = new Map(existing);
    for (const key of added) merged.set(key, key);
    const catalog = Object.fromEntries([...merged].sort(([a], [b]) => a.localeCompare(b)));
    ctx.io.out(
      `Found ${String(found.size)} key(s) in ${relative(root, src) || '.'}; ${String(added.length)} new, ${String(unused.length)} unused.\n`,
    );
    for (const key of added) ctx.io.out(`  + ${key}  (${(found.get(key) ?? []).join(', ')})\n`);
    for (const key of unused) ctx.io.out(`  ? ${key}  (not found in the sources; kept)\n`);
    if (added.length > 0 || !existsSync(out)) {
      writeFiles([{ path: out, content: JSON.stringify(catalog, null, 2) + '\n' }], {
        dryRun: options['dryRun'] === true,
        force: true,
        base: root,
        log: (line) => {
          ctx.io.out(`${line}\n`);
        },
      });
    }
    return Promise.resolve(0);
  },
};

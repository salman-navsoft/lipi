/**
 * `lipi.config.ts` (or `.js`, `.mjs`, `.json`) in the project root.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** What a size budget measures; see `Budget.type`. */
export type BudgetType = 'initial' | 'bundle' | 'anyScript' | 'anyStyle' | 'all';

/**
 * A size budget checked by `lipi build` against the emitted files.
 * Over `maximumError` fails the build; over `maximumWarning` only prints a warning.
 */
export interface Budget {
  /**
   * - `initial`: scripts and styles loaded on first page load (entry chunks
   *   and their static imports);
   * - `bundle`: the chunk named `name`;
   * - `anyScript` / `anyStyle`: each JS / CSS file;
   * - `all`: everything emitted.
   */
  readonly type: BudgetType;
  /** For `bundle`: the chunk name (e.g. `index`, or a lazy page's file name). */
  readonly name?: string;
  /** Sizes like `150kB`, `1.5MB` or a number of bytes. */
  readonly maximumWarning?: string | number;
  readonly maximumError?: string | number;
  /** Measure gzip size (default) or raw size. */
  readonly compression?: 'gzip' | 'raw';
}

/** The project configuration read from `lipi.config.*` in the project root. */
export interface LipiConfig {
  /** Selector prefix for generated components and directives. Default: `app`. */
  readonly prefix?: string;
  /** Where `lipi generate` puts files. Default: `src/app`. */
  readonly sourceRoot?: string;
  readonly budgets?: readonly Budget[];
}

/** Typed helper for `lipi.config.ts`: `export default defineConfig({ ... })`. */
export function defineConfig(config: LipiConfig): LipiConfig {
  return config;
}

const NAMES = ['lipi.config.ts', 'lipi.config.mjs', 'lipi.config.js', 'lipi.config.json'];

/** Loads the project's config, or `{}` when there is none. */
export async function loadConfig(root: string): Promise<LipiConfig> {
  for (const name of NAMES) {
    const file = join(root, name);
    if (!existsSync(file)) continue;
    let value: unknown;
    if (name.endsWith('.json')) {
      value = JSON.parse(readFileSync(file, 'utf8'));
    } else {
      // Node ≥ 22.18 strips TypeScript types itself.
      const mod = (await import(pathToFileURL(file).href)) as { default?: unknown };
      value = mod.default;
    }
    return validateConfig(value, name);
  }
  return {};
}

const UNITS: Record<string, number> = { b: 1, kb: 1000, kib: 1024, mb: 1000 ** 2, mib: 1024 ** 2 };

/** `150kB` → 150000 bytes. */
export function parseSize(value: string | number, where: string): number {
  if (typeof value === 'number') return value;
  const m = /^\s*(\d+(?:\.\d+)?)\s*([a-z]*)\s*$/i.exec(value);
  const unit = UNITS[(m?.[2] ?? '').toLowerCase() || 'b'];
  if (!m || unit === undefined) {
    throw new Error(`${where}: '${value}' is not a size (examples: 150kB, 1.5MB, 2048).`);
  }
  return Math.round(Number(m[1]) * unit);
}

function validateConfig(value: unknown, file: string): LipiConfig {
  if (typeof value !== 'object' || value === null) {
    throw new Error(`${file} must export an object (export default defineConfig({ ... })).`);
  }
  const config = value as LipiConfig;
  if (config.prefix !== undefined && !/^[a-z][a-z0-9-]*$/.test(config.prefix)) {
    throw new Error(`${file}: 'prefix' must be lower-case letters, digits and dashes.`);
  }
  for (const [i, b] of (config.budgets ?? []).entries()) {
    const where = `${file}: budgets[${String(i)}]`;
    if (!['initial', 'bundle', 'anyScript', 'anyStyle', 'all'].includes(b.type)) {
      throw new Error(`${where}: unknown type '${b.type}'.`);
    }
    if (b.type === 'bundle' && !b.name)
      throw new Error(`${where}: a 'bundle' budget needs a 'name'.`);
    if (b.maximumWarning === undefined && b.maximumError === undefined) {
      throw new Error(`${where}: set maximumWarning and/or maximumError.`);
    }
    if (b.maximumWarning !== undefined) parseSize(b.maximumWarning, where);
    if (b.maximumError !== undefined) parseSize(b.maximumError, where);
  }
  return config;
}

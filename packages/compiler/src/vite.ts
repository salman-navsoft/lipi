/**
 * The LIPI Vite plugin: compiles `@Component` classes in TypeScript files
 * (and lowers any other standard decorators), reporting template errors with
 * code frames. Template and style files are watched.
 *
 * ```ts
 * // vite.config.ts
 * import { lipi } from '@lipi-js/compiler';
 * export default defineConfig({ plugins: [lipi()] });
 * ```
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import type { Plugin } from 'vite';
import { compileFile, type CompileOptions } from './compile.js';
import { formatDiagnostic } from './format.js';

/** Options for the `lipi()` Vite plugin. */
export interface LipiPluginOptions extends Pick<CompileOptions, 'preserveWhitespace'> {
  /** Only transform files for which this returns true (default: all `.ts` files outside node_modules). */
  include?: (file: string) => boolean;
}

/** A line starting with `@identifier`: a decorator. */
const DECORATOR = /^\s*@[A-Za-z_$][\w$]*\s*(?:\(|$|\s)/m;

/**
 * Creates the LIPI Vite plugin, which compiles components in `.ts` files during `transform`.
 * Compilation errors fail the transform with code frames; template files are watched.
 */
export function lipi(options: LipiPluginOptions = {}): Plugin {
  let root = process.cwd();
  return {
    name: 'lipi',
    enforce: 'pre',
    configResolved(config) {
      root = config.root;
    },
    transform(code, id) {
      const file = id.split('?', 1)[0] ?? id;
      if (!file.endsWith('.ts') || file.endsWith('.d.ts') || file.includes('/node_modules/'))
        return null;
      if (options.include && !options.include(file)) return null;
      if (!DECORATOR.test(code)) return null;

      const result = compileFile(
        code,
        file,
        {
          readFile: (f) => {
            try {
              return readFileSync(f, 'utf8');
            } catch {
              return null;
            }
          },
          readPackageMetadata: (packageName, fromFile) =>
            readPackageMetadataFile(packageName, fromFile),
        },
        {
          scopeIdPath: relative(root, file),
          ...(options.preserveWhitespace !== undefined
            ? { preserveWhitespace: options.preserveWhitespace }
            : {}),
        },
      );
      for (const dep of result.dependencies) this.addWatchFile(dep);
      const errors = result.diagnostics.filter((d) => d.severity === 'error');
      if (errors.length > 0) {
        this.error(
          `LIPI compilation failed with ${String(errors.length)} error(s):\n\n${errors.map((d) => formatDiagnostic(d, d.source)).join('\n\n')}`,
        );
      }
      return { code: result.code, map: result.map };
    },
  };
}

/** Reads `<package>/package.json` → `lipi.metadata` (a JSON file), resolved from `fromFile`. */
export function readPackageMetadataFile(packageName: string, fromFile: string): string | null {
  try {
    const manifestPath = createRequire(fromFile).resolve(`${packageName}/package.json`);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      lipi?: { metadata?: string };
    };
    const metadata = manifest.lipi?.metadata;
    return metadata === undefined
      ? null
      : readFileSync(join(dirname(manifestPath), metadata), 'utf8');
  } catch {
    return null;
  }
}

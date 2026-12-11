/**
 * Vite plugin that lowers TC39 standard decorators (ADR-004) with the
 * TypeScript compiler.
 *
 * Why: Vite 8 transforms TypeScript with Oxc, which only implements legacy
 * (`experimentalDecorators`) decorators, and Node does not run decorators
 * natively yet. Files that contain decorators are therefore transpiled by
 * `ts.transpileModule` before Oxc sees them; all other files are untouched.
 *
 * Repository tooling: package unit tests use it to run uncompiled
 * `@Component` classes. Applications, examples and integration tests use the
 * `@lipi-js/compiler` Vite plugin instead, which compiles templates and lowers
 * decorators (ADR-018).
 */
import ts from 'typescript';
import type { Plugin } from 'vite';

/** A line that starts with `@identifier`: a decorator, not an email or JSDoc tag. */
const DECORATOR = /^\s*@[A-Za-z_$][\w$]*\s*(?:\(|$|\s)/m;

export interface StandardDecoratorsOptions {
  /** Files to leave alone (e.g. those compiled by the LIPI plugin). */
  exclude?: (file: string) => boolean;
}

export function standardDecorators(options: StandardDecoratorsOptions = {}): Plugin {
  return {
    name: 'lipi:standard-decorators',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?', 1)[0] ?? id;
      if (!file.endsWith('.ts') || file.endsWith('.d.ts') || file.includes('/node_modules/')) {
        return null;
      }
      if (options.exclude?.(file)) return null;
      if (!DECORATOR.test(code)) return null;

      const output = ts.transpileModule(code, {
        fileName: file,
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          experimentalDecorators: false,
          useDefineForClassFields: true,
          verbatimModuleSyntax: true,
          sourceMap: true,
          inlineSources: true,
        },
      });
      return {
        code: output.outputText.replace(/\/\/# sourceMappingURL=.*$/m, ''),
        map: output.sourceMapText ?? null,
      };
    },
  };
}

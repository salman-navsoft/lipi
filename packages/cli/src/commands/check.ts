import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findProjectRoot, type CliContext, type Command } from '../context.js';

/** A diagnostic as `@lipi-js/compiler` reports it (only what the CLI reads). */
interface CheckDiagnostic {
  readonly severity: 'error' | 'warning';
  readonly source: unknown;
}

/** The parts of `@lipi-js/compiler` the CLI uses. */
interface CompilerApi {
  checkProject(options: { project: string; includeCompilerErrors?: boolean }): {
    diagnostics: CheckDiagnostic[];
    files: number;
    templates: number;
  };
  formatDiagnostic(diagnostic: CheckDiagnostic, source: unknown): string;
}

/** The project's `@lipi-js/compiler`. */
async function importCompiler(root: string): Promise<CompilerApi> {
  try {
    const resolved = createRequire(join(root, 'package.json')).resolve('@lipi-js/compiler');
    return (await import(pathToFileURL(resolved).href)) as CompilerApi;
  } catch {
    throw new Error(
      '@lipi-js/compiler is not installed in this project. Add it: npm install --save-dev @lipi-js/compiler',
    );
  }
}

/**
 * Type-checks the project's TypeScript and component templates; prints every
 * diagnostic. Returns the number of errors.
 */
export async function typeCheck(
  root: string,
  project: string,
  ctx: CliContext,
  includeCompilerErrors: boolean,
): Promise<number> {
  if (!existsSync(project)) {
    throw new Error(`${relative(ctx.cwd, project) || project} not found.`);
  }
  const compiler = await importCompiler(root);
  const result = compiler.checkProject({ project, includeCompilerErrors });
  for (const d of result.diagnostics) ctx.io.err(`${compiler.formatDiagnostic(d, d.source)}\n\n`);
  const errors = result.diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = result.diagnostics.length - errors;
  const counts = [
    `${String(errors)} error${errors === 1 ? '' : 's'}`,
    ...(warnings > 0 ? [`${String(warnings)} warning${warnings === 1 ? '' : 's'}`] : []),
  ].join(', ');
  ctx.io.out(
    `Type-checked ${String(result.files)} files and ${String(result.templates)} templates: ${counts}.\n`,
  );
  return errors;
}

export const checkCommand: Command = {
  name: 'check',
  summary: 'Type-check the TypeScript code and the component templates',
  usage: 'lipi check [options]',
  options: {
    project: {
      type: 'string',
      alias: 'p',
      description: 'The tsconfig.json to use (default: tsconfig.json in the project root)',
    },
  },
  async run({ options }, ctx) {
    const root = findProjectRoot(ctx.cwd);
    const project = resolve(
      ctx.cwd,
      (options['project'] as string | undefined) ?? join(root, 'tsconfig.json'),
    );
    return (await typeCheck(root, project, ctx, true)) > 0 ? 1 : 0;
  },
};

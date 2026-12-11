import { findProjectRoot, resolveBin, type Command } from '../context.js';

/** `lipi test` / `lipi lint`: the project's own Vitest / ESLint, extra arguments after `--`. */
function toolCommand(
  name: string,
  summary: string,
  pkg: string,
  bin: string,
  defaults: readonly string[],
  watchArgs: readonly string[] | null,
): Command {
  return {
    name,
    summary,
    usage: `lipi ${name} [options] [-- <${bin} arguments>]`,
    options: watchArgs
      ? { watch: { type: 'boolean', alias: 'w', description: 'Re-run on changes' } }
      : { fix: { type: 'boolean', description: 'Fix problems that can be fixed automatically' } },
    async run({ options, rest, positionals }, ctx) {
      const root = findProjectRoot(ctx.cwd);
      const script = resolveBin(root, pkg, bin);
      const args = [
        script,
        ...(watchArgs && options['watch'] === true ? watchArgs : defaults),
        ...(options['fix'] === true ? ['--fix'] : []),
        ...positionals,
        ...rest,
      ];
      return ctx.exec(process.execPath, args, root);
    },
  };
}

export const testCommand = toolCommand(
  'test',
  'Run unit tests with Vitest',
  'vitest',
  'vitest',
  ['run'],
  ['watch'],
);
export const lintCommand = toolCommand('lint', 'Lint with ESLint', 'eslint', 'eslint', ['.'], null);

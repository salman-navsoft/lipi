/**
 * The `lipi` command runner.
 */
import { describeOptions, parseArgs, UsageError } from './args.js';
import { analyzeCommand } from './commands/analyze.js';
import { buildCommand } from './commands/build.js';
import { checkCommand } from './commands/check.js';
import { generateCommand } from './commands/generate.js';
import { i18nCommand } from './commands/i18n.js';
import { newCommand } from './commands/new.js';
import { serveCommand } from './commands/serve.js';
import { lintCommand, testCommand } from './commands/tools.js';
import { updateCommand } from './commands/update.js';
import { defaultExec, type CliContext, type CliIO, type Command } from './context.js';
import { VERSION } from './version.js';

export { VERSION };
export type { CliIO };

/** The commands the `lipi` runner knows, in the order they are listed by `lipi --help`. */
export const COMMANDS: readonly Command[] = [
  newCommand,
  serveCommand,
  buildCommand,
  checkCommand,
  generateCommand,
  testCommand,
  lintCommand,
  analyzeCommand,
  i18nCommand,
  updateCommand,
];

function usage(): string {
  const width = Math.max(...COMMANDS.map((c) => c.name.length));
  return `Usage: lipi <command> [options]

Commands:
${COMMANDS.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}${c.aliases ? ` (alias: ${c.aliases.join(', ')})` : ''}`).join('\n')}

Options:
  -v, --version  Print the LIPI CLI version
  -h, --help     Print help (also: lipi <command> --help)
`;
}

function commandHelp(c: Command): string {
  const options = describeOptions(c.options);
  return `${c.summary}.\n\nUsage: ${c.usage}\n${options ? `\nOptions:\n${options}\n` : ''}  -h, --help  Print this help\n`;
}

/**
 * Runs the CLI with the given arguments (excluding `node` and the script
 * path). Resolves with the process exit code.
 */
export async function run(
  argv: readonly string[],
  io: CliIO,
  context: Partial<Omit<CliContext, 'io'>> = {},
): Promise<number> {
  const [first, ...rest] = argv;
  if (first === undefined || first === '-h' || first === '--help') {
    io.out(usage());
    return 0;
  }
  if (first === '-v' || first === '--version') {
    io.out(`${VERSION}\n`);
    return 0;
  }
  const command = COMMANDS.find((c) => c.name === first || c.aliases?.includes(first));
  if (command === undefined) {
    io.err(`lipi: unknown command '${first}'. Run 'lipi --help' for usage.\n`);
    return 1;
  }
  const dashDash = rest.indexOf('--');
  const own = dashDash === -1 ? rest : rest.slice(0, dashDash);
  if (own.includes('-h') || own.includes('--help')) {
    io.out(commandHelp(command));
    return 0;
  }
  const ctx: CliContext = {
    io,
    cwd: context.cwd ?? process.cwd(),
    env: context.env ?? process.env,
    exec: context.exec ?? defaultExec,
    fetch: context.fetch ?? ((url, init) => fetch(url, init)),
    ...(context.signal ? { signal: context.signal } : {}),
  };
  try {
    return await command.run(parseArgs(rest, command.options), ctx);
  } catch (error) {
    if (error instanceof UsageError) {
      io.err(
        `lipi ${command.name}: ${error.message}\nRun 'lipi ${command.name} --help' for usage.\n`,
      );
      return 2;
    }
    io.err(`lipi ${command.name}: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

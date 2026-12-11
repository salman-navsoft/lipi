import { existsSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { UsageError } from '../args.js';
import type { Command } from '../context.js';
import { writeFiles } from '../files.js';
import { checkPackageName } from '../names.js';
import { appFiles, defaultSpecifier } from '../templates/app.js';

type PackageManager = 'npm' | 'pnpm' | 'yarn';

function detectPackageManager(env: Readonly<Record<string, string | undefined>>): PackageManager {
  const agent = env['npm_config_user_agent'] ?? '';
  if (agent.startsWith('pnpm')) return 'pnpm';
  if (agent.startsWith('yarn')) return 'yarn';
  return 'npm';
}

export const newCommand: Command = {
  name: 'new',
  summary: 'Create a new LIPI application',
  usage: 'lipi new <name> [options]',
  options: {
    directory: { type: 'string', description: 'Directory to create (default: the name)' },
    router: { type: 'boolean', description: 'Add @lipi-js/router with two pages (one lazy)' },
    prefix: { type: 'string', description: "Selector prefix for components (default: 'app')" },
    'package-manager': {
      type: 'string',
      choices: ['npm', 'pnpm', 'yarn'],
      description: 'Package manager for installing (default: the one running lipi, else npm)',
    },
    'skip-install': { type: 'boolean', description: 'Do not install dependencies' },
    'dry-run': { type: 'boolean', description: 'Show the files without writing them' },
    'lipi-source': {
      type: 'string',
      hidden: true,
      description: 'Link @lipi-js/* packages from a LIPI repository checkout (for development)',
    },
  },
  async run({ positionals, options }, ctx) {
    const name = positionals[0];
    if (name === undefined) throw new UsageError('Give the project a name: lipi new my-app');
    if (positionals.length > 1)
      throw new UsageError(`Unexpected argument '${String(positionals[1])}'.`);
    checkPackageName(name);
    const prefix = (options['prefix'] as string | undefined) ?? 'app';
    if (!/^[a-z][a-z0-9-]*$/.test(prefix)) {
      throw new UsageError(
        `--prefix must be lower-case letters, digits and dashes, got '${prefix}'.`,
      );
    }
    const target = resolve(ctx.cwd, (options['directory'] as string | undefined) ?? name);
    if (existsSync(target) && readdirSync(target).length > 0) {
      throw new Error(`${relative(ctx.cwd, target) || '.'} already exists and is not empty.`);
    }
    const pm =
      (options['packageManager'] as PackageManager | undefined) ?? detectPackageManager(ctx.env);
    const source = options['lipiSource'] as string | undefined;
    const lipiSpecifier = source
      ? (pkg: string) =>
          `${pm === 'pnpm' ? 'link' : 'file'}:${resolve(ctx.cwd, source, 'packages', pkg)}`
      : () => defaultSpecifier();
    const files = appFiles({
      name,
      prefix,
      router: options['router'] === true,
      lipiSpecifier,
      packageManager: pm,
    });
    const dryRun = options['dryRun'] === true;
    writeFiles(
      Object.entries(files).map(([path, content]) => ({ path: join(target, path), content })),
      {
        dryRun,
        base: ctx.cwd,
        log: (line) => {
          ctx.io.out(`${line}\n`);
        },
      },
    );
    if (dryRun) return 0;
    if (options['skipInstall'] !== true) {
      ctx.io.out(`\nInstalling dependencies with ${pm}…\n`);
      const code = await ctx.exec(pm, ['install'], target);
      if (code !== 0) {
        ctx.io.err(
          `\n${pm} install failed (exit code ${String(code)}). The project files were created; fix the problem and run '${pm} install' in ${relative(ctx.cwd, target) || '.'}.\n`,
        );
        return code;
      }
    }
    const dir = relative(ctx.cwd, target) || '.';
    ctx.io.out(
      `\nCreated ${name}. Next:\n  cd ${dir}\n${options['skipInstall'] === true ? `  ${pm} install\n` : ''}  ${pm} run dev\n`,
    );
    return 0;
  },
};

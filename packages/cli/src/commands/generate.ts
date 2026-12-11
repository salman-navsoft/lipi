import { join } from 'node:path';
import { UsageError } from '../args.js';
import { loadConfig } from '../config.js';
import { findProjectRoot, readManifest, type Command } from '../context.js';
import { writeFiles } from '../files.js';
import { checkName, kebab } from '../names.js';
import {
  SCHEMATIC_ALIASES,
  SCHEMATIC_PACKAGES,
  SCHEMATICS,
  schematicFiles,
  type Schematic,
} from '../templates/schematics.js';

export const generateCommand: Command = {
  name: 'generate',
  aliases: ['g'],
  summary: 'Generate a component, directive, pipe, service, guard, interceptor or resolver',
  usage: `lipi generate <${SCHEMATICS.join('|')}> <[path/]name> [options]`,
  options: {
    flat: { type: 'boolean', description: 'Components: no folder of their own' },
    'inline-template': {
      type: 'boolean',
      alias: 't',
      description: 'Components: inline template and styles',
    },
    'skip-tests': { type: 'boolean', description: 'No .spec.ts file' },
    'dry-run': { type: 'boolean', description: 'Show the files without writing them' },
    force: { type: 'boolean', description: 'Overwrite existing files' },
  },
  async run({ positionals, options }, ctx) {
    const [kindArg, target] = positionals;
    if (kindArg === undefined || target === undefined) {
      throw new UsageError(`Usage: ${this.usage}`);
    }
    const kind = (SCHEMATIC_ALIASES[kindArg] ?? kindArg) as Schematic;
    if (!SCHEMATICS.includes(kind)) {
      throw new UsageError(
        `Unknown schematic '${kindArg}'. Choose one of: ${SCHEMATICS.join(', ')}.`,
      );
    }
    const parts = target.split(/[\\/]/).filter((p) => p !== '');
    const name = parts.pop() as string;
    checkName(name, kind);
    for (const p of parts) checkName(p, 'folder');
    const root = findProjectRoot(ctx.cwd);
    const config = await loadConfig(root);
    const ownFolder = kind === 'component' && options['flat'] !== true;
    const dir = join(
      root,
      config.sourceRoot ?? 'src/app',
      ...parts.map(kebab),
      ...(ownFolder ? [kebab(name)] : []),
    );
    const files = schematicFiles(kind, {
      name,
      prefix: config.prefix ?? 'app',
      inlineTemplate: options['inlineTemplate'] === true,
      skipTests: options['skipTests'] === true,
    });
    writeFiles(
      Object.entries(files).map(([file, content]) => ({ path: join(dir, file), content })),
      {
        dryRun: options['dryRun'] === true,
        force: options['force'] === true,
        base: root,
        log: (line) => {
          ctx.io.out(`${line}\n`);
        },
      },
    );
    const needed = SCHEMATIC_PACKAGES[kind];
    if (needed !== undefined) {
      const manifest = readManifest(root);
      if (
        manifest.dependencies?.[needed] === undefined &&
        manifest.devDependencies?.[needed] === undefined
      ) {
        ctx.io.err(`Note: this ${kind} uses ${needed}, which is not in package.json yet.\n`);
      }
    }
    return 0;
  },
};

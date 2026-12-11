import { findProjectRoot, readManifest, type Command, type RegistryFetch } from '../context.js';
import { VERSION } from '../version.js';

/** A code migration between LIPI versions (none exist yet). */
export interface Migration {
  readonly version: string;
  readonly description: string;
  run(root: string): Promise<void>;
}

/** Registered migrations, oldest first. */
export const MIGRATIONS: readonly Migration[] = [];

/** The registry's `latest` version, or a reason it is unknown. */
async function latestVersion(name: string, fetchFn: RegistryFetch): Promise<string> {
  try {
    const res = await fetchFn(`https://registry.npmjs.org/${name.replace('/', '%2f')}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) return 'not published';
    if (!res.ok) return `registry error ${String(res.status)}`;
    const data = (await res.json()) as { 'dist-tags'?: { latest?: string } };
    return data['dist-tags']?.latest ?? 'unknown';
  } catch {
    return 'registry unreachable';
  }
}

export const updateCommand: Command = {
  name: 'update',
  summary: 'Show installed and latest @lipi-js/* versions, and run migrations',
  usage: 'lipi update [options]',
  options: {
    offline: { type: 'boolean', description: 'Do not contact the npm registry' },
  },
  async run({ options }, ctx) {
    const root = findProjectRoot(ctx.cwd);
    const manifest = readManifest(root);
    const deps = { ...manifest.dependencies, ...manifest.devDependencies };
    const lipi = Object.entries(deps).filter(([name]) => name.startsWith('@lipi-js/'));
    if (lipi.length === 0) {
      ctx.io.out('No @lipi-js/* packages in package.json.\n');
      return 0;
    }
    const offline = options['offline'] === true;
    ctx.io.out(`LIPI CLI ${VERSION}. ${offline ? '' : 'Checking the npm registry…'}\n\n`);
    const rows = await Promise.all(
      lipi.map(async ([name, range]) => [
        name,
        range,
        offline ? '-' : await latestVersion(name, ctx.fetch),
      ]),
    );
    const width = Math.max(...rows.map(([n]) => (n ?? '').length));
    ctx.io.out(`${'Package'.padEnd(width)}  Installed range  Latest\n`);
    for (const [name, range, latest] of rows)
      ctx.io.out(`${(name ?? '').padEnd(width)}  ${(range ?? '').padEnd(15)}  ${latest ?? ''}\n`);
    ctx.io.out(
      '\nThis command does not change package.json: update versions with your package manager.\n',
    );
    if (MIGRATIONS.length === 0) {
      ctx.io.out('No migrations are registered yet, so there is nothing to migrate.\n');
    } else {
      for (const m of MIGRATIONS) {
        ctx.io.out(`Running migration for ${m.version}: ${m.description}\n`);
        await m.run(root);
      }
    }
    return 0;
  },
};

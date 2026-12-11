/**
 * Verifies that every package's built `exports` entries (the main entry and
 * every JS subpath) resolve and load under plain Node (no source condition),
 * the way a consumer would import them. The main entry must export a VERSION
 * matching package.json.
 * Each package imports itself by name (package self-reference), so no root
 * dependency on every package is needed. Requires `pnpm build` first.
 *
 * Usage: node tools/scripts/check-exports.ts
 */
import { execFileSync } from 'node:child_process';
import { listPackageDirs, readManifest } from './workspace.ts';

const failures: string[] = [];
const dirs = listPackageDirs();

for (const dir of dirs) {
  const { name, version, exports = {} } = readManifest(dir);
  const subpaths = Object.keys(exports)
    .filter((key) => key !== '.' && key !== './package.json')
    .map((key) => name + key.slice(1));
  const probe = [
    `const m = await import(${JSON.stringify(name)});`,
    ...subpaths.map((s) => `await import(${JSON.stringify(s)});`),
    'process.stdout.write(String(m.VERSION));',
  ].join(' ');
  try {
    const exported = execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (exported !== version) {
      failures.push(
        `${name}: VERSION export '${exported}' does not match package.json '${version}'`,
      );
    }
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? String(error);
    failures.push(`${name}: failed to import built entries\n${stderr.trim()}`);
  }
}

if (failures.length > 0) {
  console.error(`Export check failed for ${failures.length} package(s):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exitCode = 1;
} else {
  console.log(`Export check passed for ${dirs.length} packages.`);
}

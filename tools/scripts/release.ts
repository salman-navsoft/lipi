/**
 * Release tooling for the `@lipi-js/*` packages. All packages share one version
 * (lockstep). This script never publishes: `pack` writes tarballs and prints
 * the `npm publish` commands for a person to run.
 *
 *   node tools/scripts/release.ts check                     # problems that block a release
 *   node tools/scripts/release.ts version <x.y.z> [--dry-run]
 *                                                         # set the version everywhere and
 *                                                         # date the CHANGELOG section
 *   node tools/scripts/release.ts pack [--out <dir>]        # stage and pack every package
 *                                                         # (default: release/); build first
 *
 * Staging turns each workspace manifest into what npm users get: the in-repo
 * `@lipi-js/source` export condition is removed, `workspace:*` becomes the exact
 * release version, and the repository LICENSE is added. Source maps are left
 * out because the TypeScript sources are not shipped.
 */
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { listPackageDirs, readJson, REPO_ROOT } from './workspace.ts';

export const STABILITIES = ['stable', 'experimental', 'internal'] as const;
export type Stability = (typeof STABILITIES)[number];

export interface PackageManifest {
  name: string;
  version: string;
  description?: string;
  license?: string;
  private?: boolean;
  repository?: unknown;
  files?: string[];
  bin?: Record<string, string>;
  exports?: Record<string, unknown>;
  engines?: Record<string, string>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
  publishConfig?: Record<string, unknown>;
  lipi?: { stability?: string; metadata?: string };
  [key: string]: unknown;
}

export interface WorkspacePackage {
  dir: string;
  manifest: PackageManifest;
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const SOURCE_CONDITION = '@lipi-js/source';
const VERSION_CONST = /^export const VERSION = '([^']*)';$/m;

/** The file that declares a package's `VERSION` constant. */
export function versionFile(dir: string): string {
  const version = join(dir, 'src/version.ts');
  return existsSync(version) ? version : join(dir, 'src/index.ts');
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

export function isSemver(version: string): boolean {
  return SEMVER.test(version);
}

/** Semantic-version precedence: negative if a < b, 0 if equal, positive if a > b. */
export function compareSemver(a: string, b: string): number {
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  if (!pa || !pb) throw new Error(`Not a semantic version: '${pa ? b : a}'.`);
  for (let i = 1; i <= 3; i++) {
    const diff = Number(pa[i]) - Number(pb[i]);
    if (diff !== 0) return diff;
  }
  const preA = pa[4];
  const preB = pb[4];
  if (preA === undefined || preB === undefined) {
    return (preA === undefined ? 1 : 0) - (preB === undefined ? 1 : 0);
  }
  const ia = preA.split('.');
  const ib = preB.split('.');
  for (let i = 0; i < Math.max(ia.length, ib.length); i++) {
    const x = ia[i];
    const y = ib[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) {
      const diff = Number(x) - Number(y);
      if (diff !== 0) return diff;
    } else if (nx !== ny) {
      return nx ? -1 : 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

/** The npm dist-tag for a version: prereleases go to `next`, so `latest` stays stable. */
export function distTag(version: string): 'latest' | 'next' {
  return version.includes('-') ? 'next' : 'latest';
}

/** Replaces the `export const VERSION = '…';` line of a package's version file. */
export function setSourceVersion(text: string, version: string): string {
  if (!VERSION_CONST.test(text)) throw new Error('No `export const VERSION = …` line found.');
  return text.replace(VERSION_CONST, `export const VERSION = '${version}';`);
}

/**
 * Turns the "Unreleased" section into the section of `version`, dated `date`
 * (YYYY-MM-DD), and starts a new empty "Unreleased" section above it.
 */
export function releaseChangelog(text: string, version: string, date: string): string {
  const heading = '## [Unreleased]';
  const at = text.indexOf(heading);
  if (at === -1) throw new Error(`CHANGELOG.md has no '${heading}' section.`);
  if (text.includes(`## [${version}]`)) {
    throw new Error(`CHANGELOG.md already has a section for ${version}.`);
  }
  const rest = text.slice(at + heading.length);
  const next = rest.search(/^## \[/m);
  const body = (next === -1 ? rest : rest.slice(0, next)).trim();
  if (body === '') throw new Error('The Unreleased section of CHANGELOG.md is empty.');
  return `${text.slice(0, at)}${heading}\n\n## [${version}] - ${date}${rest}`;
}

// ---------------------------------------------------------------------------
// Workspace
// ---------------------------------------------------------------------------

/** Every non-private workspace package, dependencies before their dependents. */
export function releasePackages(): WorkspacePackage[] {
  const all = listPackageDirs()
    .map((dir) => ({ dir, manifest: readJson(join(dir, 'package.json')) as PackageManifest }))
    .filter((p) => p.manifest.private !== true);
  const byName = new Map(all.map((p) => [p.manifest.name, p]));
  const ordered: WorkspacePackage[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (p: WorkspacePackage): void => {
    const s = state.get(p.manifest.name);
    if (s === 'done') return;
    if (s === 'visiting') throw new Error(`Dependency cycle through ${p.manifest.name}.`);
    state.set(p.manifest.name, 'visiting');
    for (const dep of Object.keys(p.manifest.dependencies ?? {})) {
      const target = byName.get(dep);
      if (target) visit(target);
    }
    state.set(p.manifest.name, 'done');
    ordered.push(p);
  };
  for (const p of all) visit(p);
  return ordered;
}

function exportTargets(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (value !== null && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      if (key !== SOURCE_CONDITION) exportTargets(v, out);
    }
  }
  return out;
}

function withoutSourceCondition(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== SOURCE_CONDITION)
      .map(([key, v]) => [key, withoutSourceCondition(v)]),
  );
}

export interface ReleaseProblems {
  /** Problems that make `check` and `pack` fail. */
  errors: string[];
  /** Missing information that must be provided before publishing, but doesn't stop packing. */
  warnings: string[];
}

/** Everything that stands between the workspace and a consistent set of tarballs. */
export function releaseProblems(
  packages: readonly WorkspacePackage[] = releasePackages(),
  root: string = REPO_ROOT,
): ReleaseProblems {
  const errors: string[] = [];
  const warnings: string[] = [];
  const rootManifest = readJson(join(root, 'package.json')) as PackageManifest;
  const version = rootManifest.version;
  if (!isSemver(version)) errors.push(`package.json: '${version}' is not a semantic version.`);
  const names = new Set(packages.map((p) => p.manifest.name));
  const major = Number(SEMVER.exec(version)?.[1] ?? 0);

  for (const { dir, manifest: m } of packages) {
    const at = `${m.name}:`;
    if (m.version !== version) {
      errors.push(`${at} version ${m.version} differs from the workspace version ${version}.`);
    }
    const file = versionFile(dir);
    const declared = existsSync(file) ? VERSION_CONST.exec(readFileSync(file, 'utf8'))?.[1] : '';
    if (declared !== m.version) {
      errors.push(`${at} ${relative(dir, file)} declares VERSION '${declared ?? '(none)'}'.`);
    }
    const stability = m.lipi?.stability;
    if (!STABILITIES.includes(stability as Stability)) {
      errors.push(`${at} lipi.stability must be one of ${STABILITIES.join(', ')}.`);
    } else if (stability === 'stable' && major === 0) {
      errors.push(`${at} is marked stable, but nothing is stable before 1.0.0.`);
    }
    if (m.license !== 'MIT') errors.push(`${at} license must be MIT.`);
    if (!m.description) errors.push(`${at} has no description.`);
    if (!m.engines?.['node']) errors.push(`${at} has no engines.node.`);
    if (!existsSync(join(dir, 'README.md'))) errors.push(`${at} has no README.md.`);
    if (!m.files?.includes('dist')) errors.push(`${at} files must include "dist".`);
    if (m.lipi?.metadata && !m.files?.includes(m.lipi.metadata.replace(/^\.\//, ''))) {
      errors.push(`${at} files must include its metadata file ${m.lipi.metadata}.`);
    }
    for (const [dep, range] of Object.entries(m.dependencies ?? {})) {
      if (!dep.startsWith('@lipi-js/')) continue;
      if (range !== 'workspace:*')
        errors.push(`${at} depends on ${dep}@${range}, not workspace:*.`);
      if (!names.has(dep)) errors.push(`${at} depends on ${dep}, which is not published.`);
    }
    if (
      m.peerDependencies &&
      Object.keys(m.peerDependencies).some((d) => d.startsWith('@lipi-js/'))
    ) {
      errors.push(`${at} has a @lipi-js/* peer dependency; lockstep packages use dependencies.`);
    }
    const targets = [...exportTargets(m.exports), ...Object.values(m.bin ?? {})];
    for (const target of targets) {
      if (target === './package.json') continue;
      if (!existsSync(join(dir, target))) errors.push(`${at} ${target} is missing (build first).`);
    }
  }
  const noRepository = packages.filter((p) => p.manifest.repository === undefined).length;
  if (noRepository > 0) {
    warnings.push(`${noRepository} package(s) have no repository field (no repository URL yet).`);
  }
  if (!existsSync(join(root, 'LICENSE'))) errors.push('LICENSE is missing.');
  const changelog = join(root, 'CHANGELOG.md');
  if (!existsSync(changelog) || !readFileSync(changelog, 'utf8').includes('## [Unreleased]')) {
    errors.push("CHANGELOG.md has no '## [Unreleased]' section.");
  }
  return { errors, warnings };
}

// ---------------------------------------------------------------------------
// Staging and packing
// ---------------------------------------------------------------------------

/** The manifest as published: no source condition, exact @lipi-js/* versions, no dev fields. */
export function publishManifest(manifest: PackageManifest, version: string): PackageManifest {
  const out: PackageManifest = { ...manifest, version };
  delete out.devDependencies;
  delete out.scripts;
  delete out.private;
  if (manifest.exports)
    out.exports = withoutSourceCondition(manifest.exports) as Record<string, unknown>;
  if (manifest.dependencies) {
    out.dependencies = Object.fromEntries(
      Object.entries(manifest.dependencies).map(([dep, range]) => [
        dep,
        range.startsWith('workspace:') ? version : range,
      ]),
    );
  }
  out.publishConfig = { ...manifest.publishConfig, access: 'public', tag: distTag(version) };
  return out;
}

const SOURCE_MAP_COMMENT = /\n\/\/# sourceMappingURL=\S+\s*$/;

function copyFiltered(from: string, to: string): void {
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) {
      copyFiltered(source, target);
    } else if (!entry.name.endsWith('.map') && !entry.name.endsWith('.tsbuildinfo')) {
      mkdirSync(dirname(target), { recursive: true });
      if (/\.(?:js|d\.ts)$/.test(entry.name)) {
        writeFileSync(target, readFileSync(source, 'utf8').replace(SOURCE_MAP_COMMENT, '\n'));
      } else {
        copyFileSync(source, target);
      }
    }
  }
}

/** Writes the publishable contents of one package to `stageDir`. */
export function stagePackage(pkg: WorkspacePackage, version: string, stageDir: string): void {
  rmSync(stageDir, { recursive: true, force: true });
  mkdirSync(stageDir, { recursive: true });
  for (const entry of pkg.manifest.files ?? []) {
    const source = join(pkg.dir, entry);
    if (!existsSync(source)) throw new Error(`${pkg.manifest.name}: ${entry} is missing.`);
    if (statSync(source).isDirectory()) copyFiltered(source, join(stageDir, entry));
    else copyFileSync(source, join(stageDir, entry));
  }
  copyFileSync(join(pkg.dir, 'README.md'), join(stageDir, 'README.md'));
  copyFileSync(join(REPO_ROOT, 'LICENSE'), join(stageDir, 'LICENSE'));
  writeFileSync(
    join(stageDir, 'package.json'),
    JSON.stringify(publishManifest(pkg.manifest, version), null, 2) + '\n',
  );
}

export interface PackResult {
  name: string;
  version: string;
  tarball: string;
}

/** Stages and packs every package into `outDir`; returns the tarballs in publish order. */
export function packAll(outDir: string): PackResult[] {
  const packages = releasePackages();
  const { errors } = releaseProblems(packages);
  if (errors.length > 0) throw new Error(`Cannot pack:\n  - ${errors.join('\n  - ')}`);
  const version = (readJson(join(REPO_ROOT, 'package.json')) as PackageManifest).version;
  rmSync(outDir, { recursive: true, force: true });
  const results: PackResult[] = [];
  for (const pkg of packages) {
    const stageDir = join(outDir, 'staging', pkg.manifest.name.replace('/', '__'));
    stagePackage(pkg, version, stageDir);
    const output = execFileSync(
      'npm',
      ['pack', '--ignore-scripts', '--json', '--pack-destination', outDir],
      { cwd: stageDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const [info] = JSON.parse(output) as { filename: string }[];
    if (!info) throw new Error(`npm pack printed no result for ${pkg.manifest.name}.`);
    results.push({ name: pkg.manifest.name, version, tarball: join(outDir, info.filename) });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

function setVersion(version: string, dryRun: boolean): void {
  const rootFile = join(REPO_ROOT, 'package.json');
  const current = (readJson(rootFile) as PackageManifest).version;
  if (!isSemver(version)) throw new Error(`'${version}' is not a semantic version.`);
  if (compareSemver(version, current) <= 0) {
    throw new Error(`${version} is not greater than the current version ${current}.`);
  }
  const date = new Date().toISOString().slice(0, 10);
  const writes: [string, string][] = [];
  const bump = (file: string): void => {
    const manifest = readJson(file) as PackageManifest;
    writes.push([file, JSON.stringify({ ...manifest, version }, null, 2) + '\n']);
  };
  bump(rootFile);
  for (const pkg of releasePackages()) {
    bump(join(pkg.dir, 'package.json'));
    const file = versionFile(pkg.dir);
    writes.push([file, setSourceVersion(readFileSync(file, 'utf8'), version)]);
  }
  const changelog = join(REPO_ROOT, 'CHANGELOG.md');
  writes.push([changelog, releaseChangelog(readFileSync(changelog, 'utf8'), version, date)]);
  for (const [file, text] of writes) {
    if (!dryRun) writeFileSync(file, text);
    console.log(`${dryRun ? 'Would update' : 'Updated'} ${relative(REPO_ROOT, file)}`);
  }
  // API_REFERENCE.md lists each package's VERSION constant.
  if (dryRun) {
    console.log('Would regenerate API_REFERENCE.md');
  } else {
    execFileSync(process.execPath, [join(REPO_ROOT, 'tools/scripts/api-reference.ts')], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
    });
    console.log(
      `\nVersion ${version}. Next: pnpm verify, review the diff, then pnpm release:pack.`,
    );
  }
}

function main(argv: string[]): void {
  const [command, ...rest] = argv;
  if (command === 'check') {
    const { errors, warnings } = releaseProblems();
    for (const w of warnings) console.log(`warning: ${w}`);
    for (const e of errors) console.error(`error: ${e}`);
    if (errors.length > 0) process.exitCode = 1;
    else console.log(`Release check passed for ${releasePackages().length} packages.`);
  } else if (command === 'version') {
    const version = rest.find((a) => !a.startsWith('--'));
    if (version === undefined) throw new Error('Usage: release.ts version <x.y.z> [--dry-run]');
    setVersion(version, rest.includes('--dry-run'));
  } else if (command === 'pack') {
    const outIndex = rest.indexOf('--out');
    const out = resolve(outIndex === -1 ? join(REPO_ROOT, 'release') : (rest[outIndex + 1] ?? ''));
    const { warnings } = releaseProblems();
    const results = packAll(out);
    for (const r of results) console.log(`Packed ${relative(REPO_ROOT, r.tarball)}`);
    for (const w of warnings) console.log(`warning: ${w}`);
    console.log(
      '\nNothing was published. To publish, a maintainer with access to the npm scope runs,',
      'in this order:\n',
    );
    for (const r of results) {
      const path = relative(process.cwd(), r.tarball);
      // `./`: npm reads a bare `release/x.tgz` as a GitHub `user/repo` shorthand.
      const shown = path.startsWith('..') ? r.tarball : `./${path}`;
      console.log(`  npm publish ${shown} --access public --tag ${distTag(r.version)}`);
    }
  } else {
    console.error('Usage: release.ts check | version <x.y.z> [--dry-run] | pack [--out <dir>]');
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

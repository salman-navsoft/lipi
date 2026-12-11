/**
 * Packages that ship components, directives or pipes declare
 * `"lipi": { "metadata": "./lipi-metadata.json" }` (ADR-021). This script
 * regenerates those files from the sources:
 *
 *   pnpm build && node tools/scripts/package-metadata.ts
 *
 * `tests/integration/package-metadata.spec.ts` fails when a file is stale.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { listPackageDirs, readJson, REPO_ROOT } from './workspace.ts';

export interface MetadataPackage {
  dir: string;
  /** Path of the metadata file, from package.json `lipi.metadata`. */
  file: string;
  /** Production source files (no specs). */
  sources: { fileName: string; text: string }[];
}

/** Every workspace package that declares a metadata file. */
export function metadataPackages(): MetadataPackage[] {
  const out: MetadataPackage[] = [];
  for (const dir of listPackageDirs()) {
    const manifest = readJson(join(dir, 'package.json')) as { lipi?: { metadata?: string } };
    const declared = manifest.lipi?.metadata;
    if (declared === undefined) continue;
    const src = join(dir, 'src');
    const sources = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts') && !/\.(spec|bench)\.ts$/.test(f))
      .sort()
      .map((f) => ({ fileName: join(src, f), text: readFileSync(join(src, f), 'utf8') }));
    out.push({ dir, file: join(dir, declared), sources });
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { extractPackageMetadata } = await import('@lipi-js/compiler');
  for (const pkg of metadataPackages()) {
    const json = JSON.stringify(extractPackageMetadata(pkg.sources), null, 2) + '\n';
    writeFileSync(pkg.file, json);
    console.log(`Wrote ${relative(REPO_ROOT, pkg.file)}`);
  }
}

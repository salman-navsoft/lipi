/** Each package's lipi-metadata.json must match what the compiler reads from its sources. */
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractPackageMetadata } from '../../packages/compiler/src/component-source.ts';
import { metadataPackages } from '../../tools/scripts/package-metadata.ts';
import { REPO_ROOT } from '../../tools/scripts/workspace.ts';

describe('package metadata (regenerate: pnpm build && node tools/scripts/package-metadata.ts)', () => {
  const packages = metadataPackages();

  it('covers the packages that ship declarations', () => {
    expect(packages.map((p) => relative(REPO_ROOT, p.dir)).sort()).toEqual([
      'packages/animations',
      'packages/common',
      'packages/forms',
      'packages/i18n',
      'packages/router',
    ]);
  });

  for (const pkg of packages) {
    it(`${relative(REPO_ROOT, pkg.dir)} is in sync and published`, () => {
      const committed = JSON.parse(readFileSync(pkg.file, 'utf8')) as unknown;
      expect(extractPackageMetadata(pkg.sources)).toEqual(committed);
      const manifest = JSON.parse(readFileSync(join(pkg.dir, 'package.json'), 'utf8')) as {
        lipi?: { metadata?: string };
        files?: string[];
      };
      expect(manifest.lipi?.metadata).toBe('./lipi-metadata.json');
      expect(manifest.files).toContain('lipi-metadata.json');
    });
  }
});

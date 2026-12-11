/**
 * Enforces the package layering rules (ARCHITECTURE.md §1, ADR-003, ADR-015).
 * Usage: node tools/scripts/check-layers.ts
 */
import { findLayerViolations } from './layers.ts';
import { listPackageDirs, readPackageInfo } from './workspace.ts';

const packages = listPackageDirs().map(readPackageInfo);
const violations = findLayerViolations(packages);

if (violations.length > 0) {
  console.error(`Layering check failed with ${violations.length} violation(s):`);
  for (const v of violations) console.error(`  - ${v}`);
  process.exitCode = 1;
} else {
  console.log(`Layering check passed for ${packages.length} packages.`);
}

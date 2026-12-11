/**
 * Every template in this repository (packages, examples and test fixtures)
 * type-checks: guards template type-checking against false positives.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkProject, formatDiagnostic } from '@lipi-js/compiler';
import { REPO_ROOT } from '../../tools/scripts/workspace.ts';

describe('template type-checking of this repository', () => {
  it('finds no errors', () => {
    const result = checkProject({
      project: join(REPO_ROOT, 'tsconfig.check.json'),
      // Some test fixtures contain template errors on purpose.
      includeCompilerErrors: false,
    });
    expect(result.templates).toBeGreaterThan(70);
    expect(result.diagnostics.map((d) => formatDiagnostic(d, d.source))).toEqual([]);
  }, 120_000);
});

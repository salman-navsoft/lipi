/** API_REFERENCE.md must list exactly the current public exports, each with documentation. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { API_REFERENCE_FILE, generateApiReference } from '../../tools/scripts/api-reference.ts';

describe('API_REFERENCE.md (regenerate: node tools/scripts/api-reference.ts)', () => {
  const generated = generateApiReference();

  it('is up to date', () => {
    expect(readFileSync(API_REFERENCE_FILE, 'utf8')).toBe(generated);
  });

  it('has a summary for every public export', () => {
    const undocumented = generated
      .split('\n')
      .filter((line) => line.startsWith('| `') && line.endsWith('| — |'));
    expect(undocumented).toEqual([]);
  });

  it('does not list /internal entry points', () => {
    expect(generated).not.toMatch(/^## @lipi-js\/[a-z-]+\/internal$/m);
  });
});

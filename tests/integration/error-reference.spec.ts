/** Every error code thrown by a package is documented, and docs/errors.md indexes them all. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ERROR_REFERENCE_FILE,
  generateErrorReference,
} from '../../tools/scripts/error-reference.ts';

describe('docs/errors.md (regenerate: node tools/scripts/error-reference.ts)', () => {
  const result = generateErrorReference();

  it('documents every thrown code in an error table, and no code that is not thrown', () => {
    expect(result.undocumented).toEqual([]);
    expect(result.stale).toEqual([]);
  });

  it('assigns every code to a family and never reuses retired codes', () => {
    expect(result.unclassified).toEqual([]);
    expect(result.reused).toEqual([]);
  });

  it('is up to date', () => {
    expect(readFileSync(ERROR_REFERENCE_FILE, 'utf8')).toBe(result.markdown);
  });
});

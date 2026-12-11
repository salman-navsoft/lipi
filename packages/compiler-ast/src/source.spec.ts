import { describe, expect, it } from 'vitest';
import { SourceFile } from './source.js';

describe('SourceFile', () => {
  it('maps offsets to 1-based line and column', () => {
    const file = new SourceFile('ab\ncd\n\nef');
    expect(file.location(0)).toEqual({ offset: 0, line: 1, column: 1 });
    expect(file.location(2)).toEqual({ offset: 2, line: 1, column: 3 });
    expect(file.location(3)).toEqual({ offset: 3, line: 2, column: 1 });
    expect(file.location(6)).toEqual({ offset: 6, line: 3, column: 1 });
    expect(file.location(8)).toEqual({ offset: 8, line: 4, column: 2 });
    expect(file.lineCount).toBe(4);
  });

  it('handles CRLF and lone CR line endings', () => {
    const file = new SourceFile('a\r\nb\rc');
    expect(file.location(3)).toMatchObject({ line: 2, column: 1 });
    expect(file.location(5)).toMatchObject({ line: 3, column: 1 });
    expect(file.lineText(1)).toBe('a');
    expect(file.lineText(2)).toBe('b');
    expect(file.lineText(3)).toBe('c');
  });

  it('clamps out-of-range offsets and lines', () => {
    const file = new SourceFile('abc');
    expect(file.location(-5)).toMatchObject({ offset: 0, line: 1, column: 1 });
    expect(file.location(99)).toMatchObject({ offset: 3, line: 1, column: 4 });
    expect(file.lineText(7)).toBe('');
  });

  it('uses a default url', () => {
    expect(new SourceFile('').url).toBe('template.html');
    expect(new SourceFile('', 'a.html').url).toBe('a.html');
  });
});

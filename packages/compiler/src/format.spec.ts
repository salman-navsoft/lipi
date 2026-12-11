import { describe, expect, it } from 'vitest';
import { formatDiagnostic, hasErrors, parseTemplate } from './index.js';

describe('formatDiagnostic', () => {
  it('prints location, code, message, a code frame and the hint', () => {
    const { diagnostics, source } = parseTemplate('<div>\n  <h2>{{ a = 1 }}</h2>\n</div>', {
      url: 'home.component.html',
    });
    expect(hasErrors(diagnostics)).toBe(true);
    expect(formatDiagnostic(diagnostics[0] as (typeof diagnostics)[number], source)).toBe(
      [
        'home.component.html:2:12 - error LIPI-1303: Bindings cannot contain assignments.',
        '',
        '  2 |   <h2>{{ a = 1 }}</h2>',
        `    | ${' '.repeat(11)}^`, // '=' is column 12
        '  hint: Assignments are only allowed in event handlers such as (click).',
      ].join('\n'),
    );
  });

  it('underlines the whole span and keeps tabs aligned', () => {
    const { diagnostics, source } = parseTemplate('\t<a [x]="new A()"></a>');
    expect(
      formatDiagnostic(diagnostics[0] as (typeof diagnostics)[number], source)
        .split('\n')
        .slice(2, 4),
    ).toEqual(['  1 | \t<a [x]="new A()"></a>', '    | \t        ^^^']);
  });

  it('marks zero-width spans with a single caret', () => {
    const { diagnostics, source } = parseTemplate('@if (a &&) {}');
    const lines = formatDiagnostic(diagnostics[0] as (typeof diagnostics)[number], source).split(
      '\n',
    );
    expect(lines[3]).toBe('    |          ^');
  });

  it('parses a valid template without errors', () => {
    const { diagnostics } = parseTemplate('<p>{{ ok }}</p>');
    expect(hasErrors(diagnostics)).toBe(false);
  });
});

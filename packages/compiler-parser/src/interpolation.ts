import type { Expression, Interpolation } from '@lipi-js/compiler-ast';
import { Code, type DiagnosticSink } from './diagnostics.js';
import { parseExpression } from './expression-parser.js';
import { scanExpressionEnd } from './lexer.js';
import { slice, sourceOffset, type DecodedText } from './text.js';

/**
 * Splits text such as `Hello {{ name }}!` into an Interpolation. Returns
 * `null` if the text contains no complete `{{ }}`.
 */
export function parseInterpolation(input: DecodedText, sink: DiagnosticSink): Interpolation | null {
  const text = input.text;
  const strings: string[] = [];
  const expressions: Expression[] = [];
  let cursor = 0;
  for (;;) {
    const open = text.indexOf('{{', cursor);
    if (open === -1) break;
    const close = scanExpressionEnd(text, open + 2, '}}');
    if (close === -1) {
      sink.error(Code.UnterminatedInterpolation, "Unterminated interpolation: missing '}}'.", {
        start: sourceOffset(input, open),
        end: sourceOffset(input, text.length),
      });
      break;
    }
    strings.push(text.slice(cursor, open));
    expressions.push(parseExpression(slice(input, open + 2, close), 'binding', sink));
    cursor = close + 2;
  }
  if (expressions.length === 0) return null;
  strings.push(text.slice(cursor));
  return {
    kind: 'Interpolation',
    strings,
    expressions,
    span: { start: sourceOffset(input, 0), end: sourceOffset(input, text.length) },
  };
}

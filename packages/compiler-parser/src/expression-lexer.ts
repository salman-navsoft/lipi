/**
 * Lexer for template expressions. Works on decoded text; token positions are
 * indices into that text (the parser maps them back to source offsets).
 */
import { Code } from './diagnostics.js';
import { isDigit, isIdentifierPart, isIdentifierStart, isWhitespace } from './text.js';

export type ExprTokenKind =
  'identifier' | 'keyword' | 'number' | 'string' | 'operator' | 'eof' | 'error';

export interface ExprToken {
  readonly kind: ExprTokenKind;
  /** Identifier/keyword/operator text, decoded string value, or error message. */
  readonly value: string;
  readonly numberValue: number;
  /** Diagnostic code for `error` tokens. */
  readonly code: Code | null;
  readonly start: number;
  readonly end: number;
}

/** Words with a meaning in template expressions. */
export const KEYWORDS = new Set(['true', 'false', 'null', 'undefined', 'typeof', 'this']);

/** JavaScript keywords that are rejected with a dedicated message. */
export const FORBIDDEN_KEYWORDS = new Set([
  'new',
  'function',
  'class',
  'delete',
  'void',
  'in',
  'instanceof',
  'await',
  'yield',
  'var',
  'let',
  'const',
  'if',
  'else',
  'for',
  'while',
  'do',
  'return',
  'throw',
  'try',
  'catch',
  'import',
  'export',
  'super',
  'switch',
  'case',
  'debugger',
  'with',
]);

/** Longest first, so `===` wins over `==` and `=`. */
const OPERATORS = [
  '**=',
  '===',
  '!==',
  '&&=',
  '||=',
  '??=',
  '...',
  '**',
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '??',
  '?.',
  '=>',
  '++',
  '--',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '+',
  '-',
  '*',
  '/',
  '%',
  '=',
  '<',
  '>',
  '!',
  '?',
  ':',
  '|',
  '&',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  ',',
  '.',
  ';',
];

/** Operators indexed by first character code, longest first. */
const OPERATORS_BY_CHAR: readonly (readonly string[] | undefined)[] = (() => {
  const table: string[][] = [];
  for (const op of OPERATORS) (table[op.charCodeAt(0)] ??= []).push(op);
  // forEach skips the holes of this sparse array.
  table.forEach((list) => list.sort((x, y) => y.length - x.length));
  return table;
})();

const NUMBER = /0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

function matchOperator(text: string, i: number): string | undefined {
  const candidates = OPERATORS_BY_CHAR[text.charCodeAt(i)];
  if (candidates === undefined) return undefined;
  for (let k = 0; k < candidates.length; k++) {
    const op = candidates[k] as string;
    if (op.length === 1 || text.startsWith(op, i)) return op;
  }
  return undefined;
}

const ESCAPES: Readonly<Record<string, string>> = {
  n: '\n',
  r: '\r',
  t: '\t',
  b: '\b',
  f: '\f',
  v: '\v',
  '0': '\0',
};

function token(
  kind: ExprTokenKind,
  value: string,
  start: number,
  end: number,
  numberValue = 0,
): ExprToken {
  return { kind, value, numberValue, code: null, start, end };
}

function errorToken(code: Code, message: string, start: number, end: number): ExprToken {
  return { kind: 'error', value: message, numberValue: 0, code, start, end };
}

export function tokenizeExpression(text: string): ExprToken[] {
  const tokens: ExprToken[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text.charCodeAt(i);
    if (isWhitespace(ch)) {
      i++;
      continue;
    }
    const start = i;

    if (isIdentifierStart(ch)) {
      while (i < text.length && isIdentifierPart(text.charCodeAt(i))) i++;
      const word = text.slice(start, i);
      tokens.push(token(KEYWORDS.has(word) ? 'keyword' : 'identifier', word, start, i));
      continue;
    }

    if (isDigit(ch) || (ch === 46 /* . */ && isDigit(text.charCodeAt(i + 1)))) {
      NUMBER.lastIndex = i;
      const raw = (NUMBER.exec(text) as RegExpExecArray)[0];
      i += raw.length;
      if (i < text.length && isIdentifierPart(text.charCodeAt(i))) {
        while (i < text.length && isIdentifierPart(text.charCodeAt(i))) i++;
        tokens.push(
          errorToken(Code.InvalidCharacter, `Invalid number '${text.slice(start, i)}'.`, start, i),
        );
        continue;
      }
      tokens.push(token('number', raw, start, i, Number(raw)));
      continue;
    }

    if (ch === 34 /* " */ || ch === 39 /* ' */) {
      const quote = text[i] as string;
      i++;
      let value = '';
      let terminated = false;
      let error: string | null = null;
      while (i < text.length) {
        const c = text[i] as string;
        if (c === quote) {
          terminated = true;
          i++;
          break;
        }
        if (c === '\n' || c === '\r') break;
        if (c === '\\') {
          const next = text[i + 1];
          if (next === undefined) {
            i++;
            break;
          }
          if (next === 'u' || next === 'x') {
            const m =
              next === 'x'
                ? /^x([0-9a-fA-F]{2})/.exec(text.slice(i + 1))
                : /^u(?:([0-9a-fA-F]{4})|\{([0-9a-fA-F]{1,6})\})/.exec(text.slice(i + 1));
            const hex = m ? (m[1] ?? m[2]) : undefined;
            const code = hex === undefined ? NaN : parseInt(hex, 16);
            if (!m || code > 0x10ffff) {
              error ??= `Invalid escape sequence in string.`;
              i += 2;
              continue;
            }
            value += String.fromCodePoint(code);
            i += 1 + m[0].length;
            continue;
          }
          value += ESCAPES[next] ?? next;
          i += 2;
          continue;
        }
        value += c;
        i++;
      }
      if (!terminated) {
        tokens.push(errorToken(Code.UnterminatedString, 'Unterminated string literal.', start, i));
      } else if (error !== null) {
        tokens.push(errorToken(Code.UnexpectedToken, error, start, i));
      } else {
        tokens.push(token('string', value, start, i));
      }
      continue;
    }

    if (ch === 96 /* ` */) {
      tokens.push(
        errorToken(
          Code.UnsupportedSyntax,
          'Template literals are not supported in template expressions.',
          start,
          start + 1,
        ),
      );
      i++;
      continue;
    }

    const op = matchOperator(text, i);
    if (op !== undefined) {
      // `a?.5:1` is a conditional, not optional chaining.
      if (op === '?.' && isDigit(text.charCodeAt(i + 2))) {
        tokens.push(token('operator', '?', start, start + 1));
        i++;
        continue;
      }
      tokens.push(token('operator', op, start, start + op.length));
      i += op.length;
      continue;
    }

    if (ch === 35 /* # */) {
      tokens.push(
        errorToken(
          Code.UnsupportedSyntax,
          "Private names ('#x') are not supported in template expressions.",
          start,
          start + 1,
        ),
      );
    } else {
      tokens.push(
        errorToken(
          Code.InvalidCharacter,
          `Unexpected character '${text[i] as string}'.`,
          start,
          start + 1,
        ),
      );
    }
    i++;
  }
  tokens.push(token('eof', '', text.length, text.length));
  return tokens;
}

/**
 * The `*directive="…"` microsyntax (Angular-compatible), desugared to the
 * inputs and `let-` variables of an `<ng-template>`:
 *
 * - `*ngIf="cond; else other"`  → [ngIf]="cond" [ngIfElse]="other"
 * - `*ngIf="user() as u"`       → [ngIf]="user()" let-u="ngIf"
 * - `*ngFor="let item of items; let i = index; trackBy: byId"`
 *                               → let-item [ngForOf]="items" let-i="index" [ngForTrackBy]="byId"
 */
import type { BoundAttribute, TextAttribute } from '@lipi-js/compiler-ast';
import { Code, type DiagnosticSink } from './diagnostics.js';
import { parseExpression } from './expression-parser.js';
import { slice, sourceOffset, trim, type DecodedText } from './text.js';

export interface Microsyntax {
  readonly inputs: BoundAttribute[];
  readonly variables: TextAttribute[];
}

const IDENT = /^[A-Za-z_$][\w$]*/;

/** Index of the next `;` or `,` at nesting depth 0 outside strings, or the end. */
function segmentEnd(text: string, from: number): number {
  let depth = 0;
  let quote = '';
  for (let i = from; i < text.length; i++) {
    const ch = text[i] as string;
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (depth === 0 && (ch === ';' || ch === ',')) return i;
  }
  return text.length;
}

export function parseMicrosyntax(
  directive: string,
  value: DecodedText,
  sink: DiagnosticSink,
): Microsyntax {
  const text = value.text;
  const inputs: BoundAttribute[] = [];
  const variables: TextAttribute[] = [];
  const span = (from: number, to: number) => ({
    start: sourceOffset(value, from),
    end: sourceOffset(value, to),
  });
  const variable = (name: string, key: string, from: number, to: number): void => {
    const s = span(from, to);
    variables.push({
      kind: 'TextAttribute',
      name: `let-${name}`,
      value: key,
      span: s,
      nameSpan: s,
      valueSpan: s,
    });
  };
  const binding = (name: string, expr: DecodedText, nameFrom: number, nameTo: number): void => {
    const trimmed = trim(expr);
    inputs.push({
      kind: 'BoundAttribute',
      type: 'property',
      name,
      unit: null,
      value: parseExpression(trimmed, 'binding', sink),
      span: {
        start: sourceOffset(value, nameFrom),
        end: sourceOffset(trimmed, trimmed.text.length),
      },
      nameSpan: span(nameFrom, nameTo),
      valueSpan: {
        start: sourceOffset(trimmed, 0),
        end: sourceOffset(trimmed, trimmed.text.length),
      },
    });
  };

  let i = 0;
  let first = true;
  while (i < text.length) {
    while (i < text.length && /[\s;,]/.test(text[i] as string)) i++;
    if (i >= text.length) break;

    const rest = text.slice(i);
    const letMatch = /^let\s+([A-Za-z_$][\w$]*)\s*(?:=\s*([A-Za-z_$][\w$]*))?/.exec(rest);
    if (letMatch) {
      variable(letMatch[1] as string, letMatch[2] ?? '$implicit', i, i + letMatch[0].length);
      i += letMatch[0].length;
      first = false;
      continue;
    }
    if (/^let\b/.test(rest)) {
      sink.error(
        Code.InvalidBinding,
        `Invalid 'let' in *${directive}: expected 'let name' or 'let name = key'.`,
        span(i, Math.min(text.length, i + 3)),
      );
      break;
    }

    let key = directive;
    const keyStart = i;
    if (!first) {
      const word = IDENT.exec(rest);
      if (!word) {
        sink.error(
          Code.InvalidBinding,
          `Expected a key in *${directive} microsyntax, e.g. 'trackBy: fn'.`,
          span(i, i + 1),
        );
        break;
      }
      key = directive + word[0].charAt(0).toUpperCase() + word[0].slice(1);
      i += word[0].length;
      while (i < text.length && /[\s:]/.test(text[i] as string)) i++;
    }
    const end = segmentEnd(text, i);
    let exprEnd = end;
    const asMatch = /\s+as\s+([A-Za-z_$][\w$]*)\s*$/.exec(text.slice(i, end));
    if (asMatch) exprEnd = i + asMatch.index;
    binding(
      key,
      slice(value, i, exprEnd),
      keyStart,
      first ? keyStart : keyStart + (key.length - directive.length),
    );
    if (asMatch) variable(asMatch[1] as string, key, i + asMatch.index, end);
    i = end;
    first = false;
  }
  // `*ngFor="let x of xs"` binds no `ngFor` expression; like Angular, the
  // template still carries the directive name so `[ngFor]` selectors match.
  if (!inputs.some((b) => b.name === directive)) {
    const at = span(0, 0);
    variables.unshift({
      kind: 'TextAttribute',
      name: directive,
      value: '',
      span: at,
      nameSpan: at,
      valueSpan: null,
    });
  }
  return { inputs, variables };
}

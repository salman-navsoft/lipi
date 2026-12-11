/**
 * Parsing of block parameters: the text inside `@if (…)`, `@for (…)`, etc.
 */
import {
  FOR_CONTEXT_VARIABLES,
  type Expression,
  type Span,
  type Variable,
} from '@lipi-js/compiler-ast';
import { Code, type DiagnosticSink } from './diagnostics.js';
import { parseExpression } from './expression-parser.js';
import { scanExpressionEnd } from './lexer.js';
import { slice, sourceOffset, trim, type DecodedText } from './text.js';

/** Splits on `;` at nesting depth 0, outside strings. Empty parts are kept. */
export function splitParameters(params: DecodedText): DecodedText[] {
  const parts: DecodedText[] = [];
  let start = 0;
  for (;;) {
    const end = scanExpressionEnd(params.text, start, ';');
    if (end === -1) {
      parts.push(slice(params, start, params.text.length));
      return parts;
    }
    parts.push(slice(params, start, end));
    start = end + 1;
  }
}

function spanOf(text: DecodedText, from = 0, to = text.text.length): Span {
  return { start: sourceOffset(text, from), end: sourceOffset(text, to) };
}

function variable(text: DecodedText, name: string, value: string, at: number): Variable {
  return { name, value, span: spanOf(text, at, at + name.length) };
}

export interface ConditionParameters {
  readonly condition: Expression;
  readonly alias: Variable | null;
}

/** `@if (expr)`, `@if (expr; as name)`, and the same for `@else if`. */
export function parseConditionParameters(
  blockName: string,
  params: DecodedText | null,
  headerSpan: Span,
  sink: DiagnosticSink,
): ConditionParameters {
  if (params === null || params.text.trim() === '') {
    sink.error(
      Code.InvalidBlockParameters,
      `@${blockName} requires a condition, e.g. '@${blockName} (isVisible()) { … }'.`,
      headerSpan,
    );
    return { condition: { kind: 'Empty', span: headerSpan }, alias: null };
  }
  const [first, ...rest] = splitParameters(params);
  const condition = parseExpression(first as DecodedText, 'binding', sink);
  let alias: Variable | null = null;
  for (const part of rest) {
    const trimmed = trim(part);
    if (trimmed.text === '') continue;
    const m = /^as\s+([A-Za-z_$][\w$]*)$/.exec(trimmed.text);
    if (m === null || alias !== null) {
      sink.error(
        Code.InvalidBlockParameters,
        alias !== null
          ? `@${blockName} can only have one 'as' alias.`
          : `Unrecognized @${blockName} parameter '${trimmed.text}'. Expected 'as name'.`,
        spanOf(trimmed),
      );
      continue;
    }
    const name = m[1] as string;
    alias = variable(trimmed, name, '', trimmed.text.length - name.length);
  }
  return { condition, alias };
}

export interface ForParameters {
  readonly item: Variable;
  readonly expression: Expression;
  readonly track: Expression;
  readonly contextVariables: readonly Variable[];
}

/** `@for (item of items; track item.id; let i = $index, e = $even)` */
export function parseForParameters(
  params: DecodedText | null,
  headerSpan: Span,
  sink: DiagnosticSink,
): ForParameters {
  const empty: Expression = { kind: 'Empty', span: headerSpan };
  const fallback: ForParameters = {
    item: { name: '', value: '', span: headerSpan },
    expression: empty,
    track: empty,
    contextVariables: [],
  };
  if (params === null || params.text.trim() === '') {
    sink.error(
      Code.InvalidBlockParameters,
      "@for requires parameters, e.g. '@for (item of items(); track item.id) { … }'.",
      headerSpan,
    );
    return fallback;
  }

  const [first, ...rest] = splitParameters(params);
  const head = trim(first as DecodedText);
  const m = /^([A-Za-z_$][\w$]*)\s+of\b\s*/.exec(head.text);
  if (m === null) {
    sink.error(
      Code.InvalidBlockParameters,
      "Expected '@for (item of collection; track …)'.",
      spanOf(head),
      "The first parameter must be 'name of expression'.",
    );
    return fallback;
  }
  const itemName = m[1] as string;
  const item = variable(head, itemName, '', 0);
  const collectionText = slice(head, m[0].length, head.text.length);
  const expression = parseExpression(collectionText, 'binding', sink);

  let track: Expression | null = null;
  const contextVariables: Variable[] = [];
  for (const part of rest) {
    const trimmed = trim(part);
    if (trimmed.text === '') continue;
    const keyword = /^(track|let)\b\s*/.exec(trimmed.text);
    if (keyword?.[1] === 'track') {
      if (track !== null) {
        sink.error(
          Code.InvalidBlockParameters,
          "@for can only have one 'track' expression.",
          spanOf(trimmed),
        );
        continue;
      }
      track = parseExpression(
        slice(trimmed, keyword[0].length, trimmed.text.length),
        'binding',
        sink,
      );
      continue;
    }
    if (keyword?.[1] === 'let') {
      parseLetAliases(
        slice(trimmed, keyword[0].length, trimmed.text.length),
        itemName,
        contextVariables,
        sink,
      );
      continue;
    }
    sink.error(
      Code.InvalidBlockParameters,
      `Unrecognized @for parameter '${trimmed.text}'. Expected 'track …' or 'let name = $index'.`,
      spanOf(trimmed),
    );
  }

  if (track === null) {
    sink.error(
      Code.InvalidBlockParameters,
      "@for requires a 'track' expression.",
      headerSpan,
      "Add a unique key, e.g. 'track item.id', or 'track $index' for static lists.",
    );
    track = empty;
  }
  return { item, expression, track, contextVariables };
}

function parseLetAliases(
  text: DecodedText,
  itemName: string,
  out: Variable[],
  sink: DiagnosticSink,
): void {
  let start = 0;
  const pieces: DecodedText[] = [];
  for (let i = 0; i <= text.text.length; i++) {
    if (i === text.text.length || text.text[i] === ',') {
      pieces.push(slice(text, start, i));
      start = i + 1;
    }
  }
  for (const piece of pieces) {
    const trimmed = trim(piece);
    const m = /^([A-Za-z_$][\w$]*)\s*=\s*(\$[A-Za-z]+)$/.exec(trimmed.text);
    if (m === null) {
      sink.error(
        Code.InvalidBlockParameters,
        `Invalid @for alias '${trimmed.text}'. Expected 'name = $index' (or $first, $last, $even, $odd, $count).`,
        spanOf(trimmed),
      );
      continue;
    }
    const name = m[1] as string;
    const value = m[2] as string;
    if (!(FOR_CONTEXT_VARIABLES as readonly string[]).includes(value)) {
      sink.error(
        Code.InvalidBlockParameters,
        `Unknown @for context variable '${value}'. Available: ${FOR_CONTEXT_VARIABLES.join(', ')}.`,
        spanOf(trimmed),
      );
      continue;
    }
    if (name === itemName || out.some((v) => v.name === name)) {
      sink.error(
        Code.InvalidBlockParameters,
        `Duplicate @for variable name '${name}'.`,
        spanOf(trimmed),
      );
      continue;
    }
    out.push(variable(trimmed, name, value, 0));
  }
}

/** `@switch (expr)` and `@case (expr)`. */
export function parseSingleExpression(
  blockName: string,
  params: DecodedText | null,
  headerSpan: Span,
  sink: DiagnosticSink,
): Expression {
  if (params === null || params.text.trim() === '') {
    sink.error(
      Code.InvalidBlockParameters,
      `@${blockName} requires an expression, e.g. '@${blockName} (value) { … }'.`,
      headerSpan,
    );
    return { kind: 'Empty', span: headerSpan };
  }
  return parseExpression(params, 'binding', sink);
}

/** `@else`, `@empty`, `@default` take no parameters. */
export function expectNoParameters(
  blockName: string,
  params: DecodedText | null,
  headerSpan: Span,
  sink: DiagnosticSink,
): void {
  if (params !== null) {
    const hint =
      blockName === 'else' ? "Use '@else if (condition)' for a conditional branch." : undefined;
    sink.error(
      Code.InvalidBlockParameters,
      `@${blockName} does not take parameters.`,
      headerSpan,
      hint,
    );
  }
}

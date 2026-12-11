/**
 * Template expression AST (ARCHITECTURE §7, "Expressions"). All spans are
 * absolute offsets into the template source.
 */
import type { Span } from './source.js';

interface Node {
  readonly span: Span;
}

/** Placeholder produced after a syntax error, so the tree stays well-formed. */
export interface EmptyExpr extends Node {
  readonly kind: 'Empty';
}

export interface LiteralPrimitive extends Node {
  readonly kind: 'Literal';
  readonly value: string | number | boolean | null | undefined;
}

export interface LiteralArray extends Node {
  readonly kind: 'Array';
  readonly elements: readonly Expression[];
}

export interface LiteralMapEntry {
  readonly key: string;
  /** True for `{ 'key': v }`, false for `{ key: v }` and shorthand `{ key }`. */
  readonly quoted: boolean;
  readonly value: Expression;
  readonly span: Span;
}

export interface LiteralMap extends Node {
  readonly kind: 'Object';
  readonly entries: readonly LiteralMapEntry[];
}

/** `this`: the component instance. */
export interface ThisReceiver extends Node {
  readonly kind: 'This';
}

/**
 * `name` (when `receiver` is null: resolved against template scope, then the
 * component), `a.name`, or `a?.name`.
 */
export interface PropertyRead extends Node {
  readonly kind: 'PropertyRead';
  readonly receiver: Expression | null;
  readonly name: string;
  readonly nameSpan: Span;
  readonly optional: boolean;
}

/** `a[key]` or `a?.[key]`. */
export interface KeyedRead extends Node {
  readonly kind: 'KeyedRead';
  readonly receiver: Expression;
  readonly key: Expression;
  readonly optional: boolean;
}

/** `f(args)` or `f?.(args)`. */
export interface Call extends Node {
  readonly kind: 'Call';
  readonly callee: Expression;
  readonly args: readonly Expression[];
  readonly optional: boolean;
}

export type UnaryOperator = '!' | '-' | '+' | 'typeof';

export interface Unary extends Node {
  readonly kind: 'Unary';
  readonly operator: UnaryOperator;
  readonly operand: Expression;
}

export type BinaryOperator =
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'
  | '**'
  | '=='
  | '!='
  | '==='
  | '!=='
  | '<'
  | '>'
  | '<='
  | '>='
  | '&&'
  | '||'
  | '??';

export interface Binary extends Node {
  readonly kind: 'Binary';
  readonly operator: BinaryOperator;
  readonly left: Expression;
  readonly right: Expression;
}

export interface Conditional extends Node {
  readonly kind: 'Conditional';
  readonly condition: Expression;
  readonly whenTrue: Expression;
  readonly whenFalse: Expression;
}

/** Postfix `expr!`. */
export interface NonNull extends Node {
  readonly kind: 'NonNull';
  readonly expression: Expression;
}

/** `input | name:arg1:arg2`. */
export interface Pipe extends Node {
  readonly kind: 'Pipe';
  readonly input: Expression;
  readonly name: string;
  readonly nameSpan: Span;
  readonly args: readonly Expression[];
}

export interface ArrowParameter {
  readonly name: string;
  readonly span: Span;
}

/** `(a, b) => body`. Only allowed directly as a call argument. */
export interface Arrow extends Node {
  readonly kind: 'Arrow';
  readonly params: readonly ArrowParameter[];
  readonly body: Expression;
}

/** `target = value`. Only allowed in event handlers. */
export interface Assignment extends Node {
  readonly kind: 'Assignment';
  readonly target: PropertyRead | KeyedRead;
  readonly value: Expression;
}

/** `a(); b()`: statements of an event handler. */
export interface Sequence extends Node {
  readonly kind: 'Sequence';
  readonly expressions: readonly Expression[];
}

/**
 * Text with embedded expressions: `strings[0] {{expr[0]}} strings[1] …`.
 * Always has `expressions.length + 1` strings.
 */
export interface Interpolation extends Node {
  readonly kind: 'Interpolation';
  readonly strings: readonly string[];
  readonly expressions: readonly Expression[];
}

/** Any node of a parsed template expression; switch on `kind` to narrow it. */
export type Expression =
  | EmptyExpr
  | LiteralPrimitive
  | LiteralArray
  | LiteralMap
  | ThisReceiver
  | PropertyRead
  | KeyedRead
  | Call
  | Unary
  | Binary
  | Conditional
  | NonNull
  | Pipe
  | Arrow
  | Assignment
  | Sequence
  | Interpolation;

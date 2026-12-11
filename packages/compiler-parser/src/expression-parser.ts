/**
 * Recursive-descent parser for template expressions (ARCHITECTURE §7).
 *
 * Precedence, lowest first:
 *   sequence `;` (actions only) → pipe `|` (bindings only) → assignment `=`
 *   (actions only) → conditional `?:` → `||` `??` → `&&` → equality →
 *   relational → additive → multiplicative → `**` (right-assoc) → prefix
 *   `! - + typeof` → postfix `. ?. [] () !` → primary.
 *
 * On the first syntax error the parser reports one diagnostic and returns an
 * `Empty` node covering the expression, so callers always get an AST.
 */
import type {
  ArrowParameter,
  BinaryOperator,
  Expression,
  KeyedRead,
  LiteralMapEntry,
  PropertyRead,
  Span,
  UnaryOperator,
} from '@lipi-js/compiler-ast';
import { Code, type DiagnosticSink } from './diagnostics.js';
import { FORBIDDEN_KEYWORDS, tokenizeExpression, type ExprToken } from './expression-lexer.js';
import { sourceOffset, type DecodedText } from './text.js';

/**
 * - `binding`: property bindings, interpolations, block parameters. Pipes
 *   allowed, assignments not.
 * - `action`: event handlers. Assignments and `;`-separated statements
 *   allowed, pipes not.
 */
export type ExpressionMode = 'binding' | 'action';

const BINARY_LEVELS: readonly (readonly BinaryOperator[])[] = [
  ['||', '??'],
  ['&&'],
  ['==', '!=', '===', '!=='],
  ['<', '>', '<=', '>='],
  ['+', '-'],
  ['*', '/', '%'],
];

const UNSUPPORTED_OPERATORS: Readonly<Record<string, string>> = {
  '++': "Increment ('++') is not supported in template expressions.",
  '--': "Decrement ('--') is not supported in template expressions.",
  '+=': "Compound assignment ('+=') is not supported; write 'a = a + b'.",
  '-=': "Compound assignment ('-=') is not supported; write 'a = a - b'.",
  '*=': "Compound assignment ('*=') is not supported.",
  '/=': "Compound assignment ('/=') is not supported.",
  '%=': "Compound assignment ('%=') is not supported.",
  '**=': "Compound assignment ('**=') is not supported.",
  '&&=': "Logical assignment ('&&=') is not supported.",
  '||=': "Logical assignment ('||=') is not supported.",
  '??=': "Logical assignment ('??=') is not supported.",
  '...': 'Spread syntax is not supported in template expressions.',
  '&': "Bitwise operators are not supported; did you mean '&&'?",
};

/** Internal signal to unwind after the first reported error. */
class Abort extends Error {}

export function parseExpression(
  input: DecodedText,
  mode: ExpressionMode,
  sink: DiagnosticSink,
): Expression {
  return new ExpressionParser(input, mode, sink).parse();
}

class ExpressionParser {
  private readonly tokens: ExprToken[];
  private index = 0;
  /** Decoded end index of the last consumed token. */
  private lastEnd = 0;
  private readonly input: DecodedText;
  private readonly mode: ExpressionMode;
  private readonly sink: DiagnosticSink;

  constructor(input: DecodedText, mode: ExpressionMode, sink: DiagnosticSink) {
    this.input = input;
    this.mode = mode;
    this.sink = sink;
    this.tokens = tokenizeExpression(input.text);
  }

  parse(): Expression {
    const whole = this.spanOf(0, this.input.text.length);
    if (this.peek().kind === 'eof') {
      this.sink.error(
        Code.EmptyExpression,
        'Expected an expression, but the binding is empty.',
        whole,
      );
      return { kind: 'Empty', span: whole };
    }
    try {
      const firstError = this.tokens.find((t) => t.kind === 'error');
      if (firstError)
        this.fail(firstError.code ?? Code.UnexpectedToken, firstError.value, firstError);
      const result = this.mode === 'action' ? this.parseSequence() : this.parsePipe();
      if (this.peek().kind !== 'eof') this.unexpected(this.peek());
      return result;
    } catch (error) {
      if (error instanceof Abort) return { kind: 'Empty', span: whole };
      throw error;
    }
  }

  // ---------------------------------------------------------------------------
  // Token helpers
  // ---------------------------------------------------------------------------

  private peek(ahead = 0): ExprToken {
    return this.tokens[Math.min(this.index + ahead, this.tokens.length - 1)] as ExprToken;
  }

  private advance(): ExprToken {
    const tok = this.peek();
    if (tok.kind !== 'eof') this.index++;
    this.lastEnd = tok.end;
    return tok;
  }

  private isOp(value: string, ahead = 0): boolean {
    const tok = this.peek(ahead);
    return tok.kind === 'operator' && tok.value === value;
  }

  private consumeOp(value: string): boolean {
    if (!this.isOp(value)) return false;
    this.advance();
    return true;
  }

  private expectOp(value: string): void {
    if (!this.consumeOp(value)) {
      const tok = this.peek();
      this.fail(
        Code.UnexpectedToken,
        tok.kind === 'eof'
          ? `Expected '${value}' but the expression ended.`
          : `Expected '${value}' but found '${this.describe(tok)}'.`,
        tok,
      );
    }
  }

  private spanOf(start: number, end: number): Span {
    return { start: sourceOffset(this.input, start), end: sourceOffset(this.input, end) };
  }

  /** Span from decoded index `start` to the end of the last consumed token. */
  private spanFrom(start: number): Span {
    return this.spanOf(start, this.lastEnd);
  }

  private describe(tok: ExprToken): string {
    if (tok.kind === 'eof') return 'end of expression';
    return this.input.text.slice(tok.start, tok.end);
  }

  private fail(code: Code, message: string, tok: ExprToken, hint?: string): never {
    const end = tok.kind === 'eof' ? tok.end : Math.max(tok.end, tok.start + 1);
    this.sink.error(code, message, this.spanOf(tok.start, end), hint);
    throw new Abort();
  }

  private unexpected(tok: ExprToken): never {
    if (tok.kind === 'identifier' && FORBIDDEN_KEYWORDS.has(tok.value)) {
      this.fail(
        Code.UnsupportedSyntax,
        `'${tok.value}' is not supported in template expressions.`,
        tok,
      );
    }
    if (tok.kind === 'operator' && UNSUPPORTED_OPERATORS[tok.value] !== undefined) {
      this.fail(Code.UnsupportedSyntax, UNSUPPORTED_OPERATORS[tok.value] as string, tok);
    }
    if (tok.kind === 'operator' && tok.value === '|' && this.mode === 'action') {
      this.fail(Code.PipeNotAllowed, 'Pipes are not allowed in event handlers.', tok);
    }
    if (tok.kind === 'operator' && tok.value === '=' && this.mode === 'binding') {
      this.fail(
        Code.AssignmentNotAllowed,
        'Bindings cannot contain assignments.',
        tok,
        'Assignments are only allowed in event handlers such as (click).',
      );
    }
    if (tok.kind === 'operator' && tok.value === ';') {
      this.fail(
        Code.UnexpectedToken,
        this.mode === 'binding'
          ? "Bindings cannot contain multiple statements (';')."
          : "Unexpected ';'.",
        tok,
      );
    }
    if (tok.kind === 'operator' && tok.value === ',') {
      this.fail(
        Code.UnsupportedSyntax,
        'The comma operator is not supported in template expressions.',
        tok,
      );
    }
    if (tok.kind === 'eof') this.fail(Code.UnexpectedToken, 'Unexpected end of expression.', tok);
    this.fail(Code.UnexpectedToken, `Unexpected token '${this.describe(tok)}'.`, tok);
  }

  // ---------------------------------------------------------------------------
  // Grammar
  // ---------------------------------------------------------------------------

  /** Action: `stmt (';' stmt)* ';'?` */
  private parseSequence(): Expression {
    const start = this.peek().start;
    const expressions = [this.parseAssignment()];
    while (this.consumeOp(';')) {
      if (this.peek().kind === 'eof') break;
      expressions.push(this.parseAssignment());
    }
    return expressions.length === 1
      ? (expressions[0] as Expression)
      : { kind: 'Sequence', expressions, span: this.spanFrom(start) };
  }

  /** Binding: `conditional ('|' name (':' arg)*)*` */
  private parsePipe(): Expression {
    const start = this.peek().start;
    let result = this.parseConditional();
    while (this.isOp('|')) {
      this.advance();
      const nameTok = this.peek();
      if (nameTok.kind !== 'identifier' && nameTok.kind !== 'keyword') {
        this.fail(
          Code.UnexpectedToken,
          `Expected a pipe name after '|' but found '${this.describe(nameTok)}'.`,
          nameTok,
        );
      }
      this.advance();
      const args: Expression[] = [];
      while (this.consumeOp(':')) args.push(this.parseConditional());
      result = {
        kind: 'Pipe',
        input: result,
        name: nameTok.value,
        nameSpan: this.spanOf(nameTok.start, nameTok.end),
        args,
        span: this.spanFrom(start),
      };
    }
    return result;
  }

  /** Action: `conditional ('=' assignment)?` */
  private parseAssignment(): Expression {
    const start = this.peek().start;
    const target = this.parseConditional();
    if (!this.isOp('=')) return target;
    const eq = this.advance();
    if (!isAssignable(target)) {
      this.fail(
        Code.InvalidAssignmentTarget,
        'Invalid assignment target: only properties (a.b) and keyed reads (a[b]) can be assigned.',
        eq,
      );
    }
    const value = this.parseAssignment();
    return { kind: 'Assignment', target, value, span: this.spanFrom(start) };
  }

  /** Expressions allowed inside parentheses, brackets and arguments. */
  private parseNested(): Expression {
    return this.mode === 'action' ? this.parseAssignment() : this.parsePipe();
  }

  private parseConditional(): Expression {
    const start = this.peek().start;
    const condition = this.parseBinary(0);
    if (!this.consumeOp('?')) return condition;
    const whenTrue = this.parseConditional();
    this.expectOp(':');
    const whenFalse = this.parseConditional();
    return { kind: 'Conditional', condition, whenTrue, whenFalse, span: this.spanFrom(start) };
  }

  private parseBinary(level: number): Expression {
    const operators = BINARY_LEVELS[level];
    if (operators === undefined) return this.parseExponent();
    const start = this.peek().start;
    let left = this.parseBinary(level + 1);
    for (;;) {
      const tok = this.peek();
      if (tok.kind !== 'operator' || !(operators as readonly string[]).includes(tok.value))
        return left;
      this.advance();
      const right = this.parseBinary(level + 1);
      left = {
        kind: 'Binary',
        operator: tok.value as BinaryOperator,
        left,
        right,
        span: this.spanFrom(start),
      };
    }
  }

  private parseExponent(): Expression {
    const start = this.peek().start;
    const base = this.parsePrefix();
    if (!this.consumeOp('**')) return base;
    const exponent = this.parseExponent();
    return {
      kind: 'Binary',
      operator: '**',
      left: base,
      right: exponent,
      span: this.spanFrom(start),
    };
  }

  private parsePrefix(): Expression {
    const tok = this.peek();
    let operator: UnaryOperator | null = null;
    if (tok.kind === 'operator' && (tok.value === '!' || tok.value === '-' || tok.value === '+')) {
      operator = tok.value;
    } else if (tok.kind === 'keyword' && tok.value === 'typeof') {
      operator = 'typeof';
    }
    if (operator === null) return this.parsePostfix();
    this.advance();
    const operand = this.parsePrefix();
    return { kind: 'Unary', operator, operand, span: this.spanFrom(tok.start) };
  }

  private parsePostfix(): Expression {
    const start = this.peek().start;
    let expr = this.parsePrimary();
    for (;;) {
      if (this.consumeOp('.')) {
        expr = this.parseMember(expr, false, start);
      } else if (this.isOp('?.')) {
        this.advance();
        if (this.consumeOp('(')) {
          expr = {
            kind: 'Call',
            callee: expr,
            args: this.parseArguments(),
            optional: true,
            span: this.spanFrom(start),
          };
        } else if (this.consumeOp('[')) {
          const key = this.parseNested();
          this.expectOp(']');
          expr = {
            kind: 'KeyedRead',
            receiver: expr,
            key,
            optional: true,
            span: this.spanFrom(start),
          };
        } else {
          expr = this.parseMember(expr, true, start);
        }
      } else if (this.consumeOp('[')) {
        const key = this.parseNested();
        this.expectOp(']');
        expr = {
          kind: 'KeyedRead',
          receiver: expr,
          key,
          optional: false,
          span: this.spanFrom(start),
        };
      } else if (this.consumeOp('(')) {
        expr = {
          kind: 'Call',
          callee: expr,
          args: this.parseArguments(),
          optional: false,
          span: this.spanFrom(start),
        };
      } else if (this.isOp('!')) {
        this.advance();
        expr = { kind: 'NonNull', expression: expr, span: this.spanFrom(start) };
      } else {
        return expr;
      }
    }
  }

  private parseMember(receiver: Expression, optional: boolean, start: number): PropertyRead {
    const nameTok = this.peek();
    if (nameTok.kind !== 'identifier' && nameTok.kind !== 'keyword') {
      this.fail(
        Code.UnexpectedToken,
        `Expected a property name after '${optional ? '?.' : '.'}' but found '${this.describe(nameTok)}'.`,
        nameTok,
      );
    }
    this.advance();
    return {
      kind: 'PropertyRead',
      receiver,
      name: nameTok.value,
      nameSpan: this.spanOf(nameTok.start, nameTok.end),
      optional,
      span: this.spanFrom(start),
    };
  }

  /** After `(`: arguments up to and including `)`. Arrows are allowed here. */
  private parseArguments(): Expression[] {
    const args: Expression[] = [];
    if (this.consumeOp(')')) return args;
    do {
      if (this.isOp(')')) break; // trailing comma
      args.push(this.isArrowAhead() ? this.parseArrow() : this.parseNested());
    } while (this.consumeOp(','));
    this.expectOp(')');
    return args;
  }

  private isArrowAhead(): boolean {
    const first = this.peek();
    if (first.kind === 'identifier' && this.isOp('=>', 1)) return true;
    if (!this.isOp('(')) return false;
    let i = 1;
    if (this.isOp(')', i)) return this.isOp('=>', i + 1);
    for (;;) {
      if (this.peek(i).kind !== 'identifier') return false;
      i++;
      if (this.isOp(')', i)) return this.isOp('=>', i + 1);
      if (!this.isOp(',', i)) return false;
      i++;
    }
  }

  private parseArrow(): Expression {
    const start = this.peek().start;
    const params: ArrowParameter[] = [];
    const addParam = (tok: ExprToken): void => {
      if (FORBIDDEN_KEYWORDS.has(tok.value))
        this.fail(
          Code.UnsupportedSyntax,
          `'${tok.value}' cannot be used as a parameter name.`,
          tok,
        );
      if (tok.value.startsWith('$$'))
        this.fail(
          Code.UnsupportedSyntax,
          `'${tok.value}' cannot be used as a parameter name: names starting with '$$' are reserved for compiled code.`,
          tok,
        );
      if (params.some((p) => p.name === tok.value))
        this.fail(Code.UnexpectedToken, `Duplicate parameter name '${tok.value}'.`, tok);
      params.push({ name: tok.value, span: this.spanOf(tok.start, tok.end) });
    };
    if (this.consumeOp('(')) {
      while (!this.isOp(')')) {
        addParam(this.advance());
        this.consumeOp(',');
      }
      this.advance(); // )
    } else {
      addParam(this.advance());
    }
    this.expectOp('=>');
    if (this.isOp('{')) {
      this.fail(
        Code.UnsupportedSyntax,
        'Arrow functions with a block body are not supported; use an expression body.',
        this.peek(),
      );
    }
    const body = this.mode === 'action' ? this.parseAssignment() : this.parseConditional();
    return { kind: 'Arrow', params, body, span: this.spanFrom(start) };
  }

  private parsePrimary(): Expression {
    const tok = this.peek();
    const start = tok.start;

    switch (tok.kind) {
      case 'number':
        this.advance();
        return { kind: 'Literal', value: tok.numberValue, span: this.spanFrom(start) };
      case 'string':
        this.advance();
        return { kind: 'Literal', value: tok.value, span: this.spanFrom(start) };
      case 'keyword':
        this.advance();
        switch (tok.value) {
          case 'true':
            return { kind: 'Literal', value: true, span: this.spanFrom(start) };
          case 'false':
            return { kind: 'Literal', value: false, span: this.spanFrom(start) };
          case 'null':
            return { kind: 'Literal', value: null, span: this.spanFrom(start) };
          case 'undefined':
            return { kind: 'Literal', value: undefined, span: this.spanFrom(start) };
          case 'this':
            return { kind: 'This', span: this.spanFrom(start) };
          default:
            return this.unexpected(tok);
        }
      case 'identifier':
        if (FORBIDDEN_KEYWORDS.has(tok.value)) {
          this.fail(
            Code.UnsupportedSyntax,
            `'${tok.value}' is not supported in template expressions.`,
            tok,
          );
        }
        if (this.isOp('=>', 1)) {
          this.fail(
            Code.ArrowNotAllowed,
            'Arrow functions are only allowed as function call arguments.',
            tok,
          );
        }
        this.advance();
        return {
          kind: 'PropertyRead',
          receiver: null,
          name: tok.value,
          nameSpan: this.spanOf(tok.start, tok.end),
          optional: false,
          span: this.spanFrom(start),
        };
      case 'operator':
        if (tok.value === '(') {
          if (this.isArrowAhead()) {
            this.fail(
              Code.ArrowNotAllowed,
              'Arrow functions are only allowed as function call arguments.',
              tok,
            );
          }
          this.advance();
          const inner = this.parseNested();
          this.expectOp(')');
          return inner;
        }
        if (tok.value === '[') {
          this.advance();
          const elements: Expression[] = [];
          while (!this.isOp(']')) {
            if (this.isOp(','))
              this.fail(Code.UnsupportedSyntax, 'Array holes are not supported.', this.peek());
            elements.push(this.parseNested());
            if (!this.consumeOp(',')) break;
          }
          this.expectOp(']');
          return { kind: 'Array', elements, span: this.spanFrom(start) };
        }
        if (tok.value === '{') {
          this.advance();
          return this.parseObject(start);
        }
        return this.unexpected(tok);
      default:
        return this.unexpected(tok);
    }
  }

  /** After `{`. */
  private parseObject(start: number): Expression {
    const entries: LiteralMapEntry[] = [];
    while (!this.isOp('}')) {
      const keyTok = this.peek();
      const entryStart = keyTok.start;
      let key: string;
      let quoted = false;
      if (keyTok.kind === 'identifier' || keyTok.kind === 'keyword') {
        key = keyTok.value;
      } else if (keyTok.kind === 'string') {
        key = keyTok.value;
        quoted = true;
      } else if (keyTok.kind === 'number') {
        key = String(keyTok.numberValue);
      } else {
        this.fail(
          Code.UnexpectedToken,
          `Expected a property name in object literal but found '${this.describe(keyTok)}'.`,
          keyTok,
        );
      }
      this.advance();
      let value: Expression;
      if (this.consumeOp(':')) {
        value = this.parseNested();
      } else if (keyTok.kind === 'identifier') {
        value = {
          kind: 'PropertyRead',
          receiver: null,
          name: key,
          nameSpan: this.spanOf(keyTok.start, keyTok.end),
          optional: false,
          span: this.spanOf(keyTok.start, keyTok.end),
        };
      } else {
        this.fail(Code.UnexpectedToken, `Expected ':' after property name '${key}'.`, this.peek());
      }
      entries.push({ key, quoted, value, span: this.spanFrom(entryStart) });
      if (!this.consumeOp(',')) break;
    }
    this.expectOp('}');
    return { kind: 'Object', entries, span: this.spanFrom(start) };
  }
}

function isAssignable(expr: Expression): expr is PropertyRead | KeyedRead {
  return (expr.kind === 'PropertyRead' || expr.kind === 'KeyedRead') && !expr.optional;
}

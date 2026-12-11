/**
 * Template lexer: turns template source into a flat token stream. It never
 * throws; problems are reported to the {@link DiagnosticSink} and lexing
 * continues.
 */
import { span, type Span } from '@lipi-js/compiler-ast';
import { Code, type DiagnosticSink } from './diagnostics.js';
import { matchEntity } from './entities.js';
import {
  isAsciiLetter,
  isIdentifierPart,
  isIdentifierStart,
  isWhitespace,
  TextBuilder,
  verbatim,
  type DecodedText,
} from './text.js';

export type Token =
  | { readonly type: 'Text'; readonly text: DecodedText; readonly span: Span }
  | {
      readonly type: 'Interpolation';
      /** Decoded expression text between the braces. */
      readonly expression: DecodedText;
      readonly span: Span;
    }
  | {
      readonly type: 'TagOpenStart';
      readonly name: string;
      readonly span: Span;
      readonly nameSpan: Span;
    }
  | {
      readonly type: 'Attribute';
      readonly name: string;
      readonly nameSpan: Span;
      /** `null` for an attribute without `=`. */
      readonly value: DecodedText | null;
      readonly valueSpan: Span | null;
      readonly span: Span;
    }
  | { readonly type: 'TagOpenEnd'; readonly selfClosing: boolean; readonly span: Span }
  | { readonly type: 'TagClose'; readonly name: string; readonly span: Span }
  | { readonly type: 'Comment'; readonly value: string; readonly span: Span }
  | {
      readonly type: 'BlockOpen';
      /** e.g. `if`, `else if`, `for`. */
      readonly name: string;
      readonly nameSpan: Span;
      /** Raw text between the parentheses, or `null` without parentheses. */
      readonly parameters: DecodedText | null;
      /** From `@` to `{`. */
      readonly span: Span;
    }
  | { readonly type: 'BlockClose'; readonly span: Span }
  | {
      readonly type: 'Let';
      readonly name: string;
      readonly nameSpan: Span;
      readonly value: DecodedText;
      /** From `@` to `;`. */
      readonly span: Span;
    }
  | { readonly type: 'EOF'; readonly span: Span };

/** Elements whose content is not markup. */
const RAW_TEXT = new Set(['script', 'style']);
const ESCAPABLE_RAW_TEXT = new Set(['textarea', 'title']);

const CH = {
  lt: 60,
  gt: 62,
  slash: 47,
  eq: 61,
  bang: 33,
  dash: 45,
  amp: 38,
  at: 64,
  lbrace: 123,
  rbrace: 125,
  lparen: 40,
  rparen: 41,
  semi: 59,
  dq: 34,
  sq: 39,
  backtick: 96,
  backslash: 92,
} as const;

/**
 * Scans a JavaScript-like expression region starting at `from` and returns
 * the index of `terminator` at nesting depth 0 (outside strings), or -1.
 * Used for `{{ }}`, block parameters and `@let` values.
 */
export function scanExpressionEnd(
  source: string,
  from: number,
  terminator: '}}' | ')' | ';',
  stopAtNewTag = false,
): number {
  let depth = 0;
  let quote = 0;
  for (let i = from; i < source.length; i++) {
    const ch = source.charCodeAt(i);
    if (quote !== 0) {
      if (ch === CH.backslash) i++;
      else if (ch === quote) quote = 0;
      continue;
    }
    if (ch === CH.dq || ch === CH.sq || ch === CH.backtick) {
      quote = ch;
      continue;
    }
    if (depth === 0) {
      if (terminator === '}}' && ch === CH.rbrace && source.charCodeAt(i + 1) === CH.rbrace)
        return i;
      if (terminator === ')' && ch === CH.rparen) return i;
      if (terminator === ';' && ch === CH.semi) return i;
    }
    if (ch === CH.lparen || ch === 91 /* [ */ || ch === CH.lbrace) depth++;
    else if (ch === CH.rparen || ch === 93 /* ] */ || ch === CH.rbrace) {
      if (depth === 0 && terminator === ')') return -1;
      depth = Math.max(0, depth - 1);
    }
    if (stopAtNewTag && ch === CH.lt && source.startsWith('</', i)) return -1;
  }
  return -1;
}

export function tokenize(source: string, sink: DiagnosticSink): Token[] {
  return new Lexer(source, sink).run();
}

class Lexer {
  private pos = 0;
  private readonly tokens: Token[] = [];
  private readonly source: string;
  private readonly sink: DiagnosticSink;

  constructor(source: string, sink: DiagnosticSink) {
    this.source = source;
    this.sink = sink;
  }

  run(): Token[] {
    while (this.pos < this.source.length) this.lexContent();
    this.tokens.push({ type: 'EOF', span: span(this.source.length, this.source.length) });
    return this.tokens;
  }

  private code(at = this.pos): number {
    return this.source.charCodeAt(at);
  }

  private startsWith(text: string, at = this.pos): boolean {
    return this.source.startsWith(text, at);
  }

  // -------------------------------------------------------------------------
  // Text content
  // -------------------------------------------------------------------------

  /** Lexes text until the next markup construct, then that construct. */
  private lexContent(): void {
    this.lexText({ interpolation: true, markup: true, endTag: null, decode: true });
  }

  /**
   * Accumulates text (decoding entities if `decode`) until a construct that
   * ends it. In raw-text mode (`endTag` set) only `</endTag` ends it.
   */
  private lexText(mode: {
    interpolation: boolean;
    markup: boolean;
    endTag: string | null;
    decode: boolean;
  }): void {
    const start = this.pos;
    const builder = new TextBuilder(this.source, start);
    let chunkStart = start;
    const flush = (): void => {
      builder.appendVerbatim(chunkStart, this.pos);
      if (builder.length > 0) {
        this.tokens.push({
          type: 'Text',
          text: builder.finish(this.pos),
          span: span(start, this.pos),
        });
      }
    };

    while (this.pos < this.source.length) {
      const ch = this.code();

      if (mode.endTag !== null) {
        if (ch === CH.lt && this.isEndTagOf(mode.endTag)) break;
      } else if (mode.markup) {
        if (ch === CH.lt) {
          const next = this.code(this.pos + 1);
          if (isAsciiLetter(next) || next === CH.slash || this.startsWith('<!--')) break;
        } else if (ch === CH.at && isAsciiLetter(this.code(this.pos + 1))) {
          break;
        } else if (ch === CH.rbrace) {
          break;
        }
      }
      if (mode.interpolation && ch === CH.lbrace && this.code(this.pos + 1) === CH.lbrace) break;

      if (mode.decode && ch === CH.amp) {
        const entityStart = this.pos;
        const decoded = this.decodeEntity();
        if (decoded !== null) {
          builder.appendVerbatim(chunkStart, entityStart);
          builder.appendDecoded(decoded.value, entityStart);
          chunkStart = this.pos;
          continue;
        }
      }
      this.pos++;
    }
    flush();
    if (this.pos >= this.source.length) return;

    // What ended the text?
    const ch = this.code();
    if (mode.endTag !== null && ch === CH.lt) return; // caller lexes the end tag
    if (mode.interpolation && ch === CH.lbrace) {
      this.lexInterpolation();
      return;
    }
    if (!mode.markup) return;
    if (this.startsWith('<!--')) this.lexComment();
    else if (this.startsWith('</')) this.lexClosingTag();
    else if (ch === CH.lt) this.lexTag();
    else if (ch === CH.at) this.lexBlockStart();
    else if (ch === CH.rbrace) {
      this.tokens.push({ type: 'BlockClose', span: span(this.pos, this.pos + 1) });
      this.pos++;
    }
  }

  /** Decodes a character reference at `pos`, advancing past it, or returns null. */
  private decodeEntity(): { value: string; start: number } | null {
    const start = this.pos;
    const match = matchEntity(this.source, start);
    switch (match.kind) {
      case 'none':
        return null;
      case 'decoded':
        this.pos += match.length;
        return { value: match.value, start };
      case 'unknown':
        this.sink.error(
          Code.UnknownEntity,
          `Unknown HTML entity '&${match.name};'.`,
          span(start, start + match.length),
          "Use a numeric character reference instead, e.g. '&#169;'.",
        );
        return null;
      case 'invalid-number':
        this.sink.error(
          Code.InvalidNumericEntity,
          'Numeric character reference does not denote a valid character.',
          span(start, start + match.length),
        );
        return null;
    }
  }

  private lexInterpolation(): void {
    const start = this.pos;
    const exprStart = start + 2;
    const end = scanExpressionEnd(this.source, exprStart, '}}', true);
    if (end === -1) {
      // Recover: treat everything up to the next markup boundary as the expression.
      let stop = exprStart;
      while (stop < this.source.length && !this.source.startsWith('<', stop)) stop++;
      this.sink.error(
        Code.UnterminatedInterpolation,
        "Unterminated interpolation: missing '}}'.",
        span(start, stop),
      );
      this.tokens.push({
        type: 'Interpolation',
        expression: this.decodeRange(exprStart, stop),
        span: span(start, stop),
      });
      this.pos = stop;
      return;
    }
    this.tokens.push({
      type: 'Interpolation',
      expression: this.decodeRange(exprStart, end),
      span: span(start, end + 2),
    });
    this.pos = end + 2;
  }

  /** Entity-decodes `source[from, to)` without reporting diagnostics twice. */
  private decodeRange(from: number, to: number, report = false): DecodedText {
    const builder = new TextBuilder(this.source, from);
    let chunkStart = from;
    let i = this.source.indexOf('&', from);
    while (i !== -1 && i < to) {
      const match = matchEntity(this.source, i);
      if (match.kind === 'decoded' && i + match.length <= to) {
        builder.appendVerbatim(chunkStart, i);
        builder.appendDecoded(match.value, i);
        i += match.length;
        chunkStart = i;
      } else {
        if (report && match.kind === 'unknown') {
          this.sink.error(
            Code.UnknownEntity,
            `Unknown HTML entity '&${match.name};'.`,
            span(i, i + match.length),
            "Use a numeric character reference instead, e.g. '&#169;'.",
          );
        }
        i++;
      }
      i = this.source.indexOf('&', i);
    }
    builder.appendVerbatim(chunkStart, to);
    return builder.finish(to);
  }

  private lexComment(): void {
    const start = this.pos;
    const end = this.source.indexOf('-->', start + 4);
    if (end === -1) {
      this.sink.error(
        Code.UnterminatedComment,
        "Unterminated comment: missing '-->'.",
        span(start, this.source.length),
      );
      this.tokens.push({
        type: 'Comment',
        value: this.source.slice(start + 4),
        span: span(start, this.source.length),
      });
      this.pos = this.source.length;
      return;
    }
    this.tokens.push({
      type: 'Comment',
      value: this.source.slice(start + 4, end),
      span: span(start, end + 3),
    });
    this.pos = end + 3;
  }

  // -------------------------------------------------------------------------
  // Tags
  // -------------------------------------------------------------------------

  private readTagName(): string {
    const start = this.pos;
    while (this.pos < this.source.length) {
      const ch = this.code();
      if (isWhitespace(ch) || ch === CH.gt || ch === CH.slash || ch === CH.lt || ch === CH.eq)
        break;
      this.pos++;
    }
    return this.source.slice(start, this.pos);
  }

  private skipWhitespace(): void {
    while (this.pos < this.source.length && isWhitespace(this.code())) this.pos++;
  }

  private lexTag(): void {
    const start = this.pos;
    this.pos++; // <
    const nameStart = this.pos;
    const name = this.readTagName();
    this.tokens.push({
      type: 'TagOpenStart',
      name,
      span: span(start, this.pos),
      nameSpan: span(nameStart, this.pos),
    });

    for (;;) {
      this.skipWhitespace();
      if (this.pos >= this.source.length) {
        this.sink.error(
          Code.UnterminatedTag,
          `Unterminated start tag <${name}>: missing '>'.`,
          span(start, this.pos),
        );
        this.tokens.push({
          type: 'TagOpenEnd',
          selfClosing: false,
          span: span(this.pos, this.pos),
        });
        return;
      }
      const ch = this.code();
      if (ch === CH.gt) {
        this.tokens.push({
          type: 'TagOpenEnd',
          selfClosing: false,
          span: span(this.pos, this.pos + 1),
        });
        this.pos++;
        break;
      }
      if (ch === CH.slash && this.code(this.pos + 1) === CH.gt) {
        this.tokens.push({
          type: 'TagOpenEnd',
          selfClosing: true,
          span: span(this.pos, this.pos + 2),
        });
        this.pos += 2;
        return;
      }
      if (ch === CH.lt) {
        this.sink.error(
          Code.UnterminatedTag,
          `Unterminated start tag <${name}>: missing '>' before '<'.`,
          span(start, this.pos),
        );
        this.tokens.push({
          type: 'TagOpenEnd',
          selfClosing: false,
          span: span(this.pos, this.pos),
        });
        return;
      }
      if (ch === CH.slash || ch === CH.eq || ch === CH.dq || ch === CH.sq) {
        this.sink.error(
          Code.InvalidAttribute,
          `Unexpected character '${this.source[this.pos] as string}' in start tag <${name}>.`,
          span(this.pos, this.pos + 1),
        );
        this.pos++;
        if (ch === CH.eq) this.skipAttributeValue();
        continue;
      }
      this.lexAttribute();
    }

    // Raw-text elements: their content is not markup.
    const lower = name.toLowerCase();
    if (RAW_TEXT.has(lower)) {
      this.lexText({ interpolation: false, markup: false, endTag: lower, decode: false });
    } else if (ESCAPABLE_RAW_TEXT.has(lower)) {
      while (this.pos < this.source.length && !this.isEndTagOf(lower)) {
        this.lexText({ interpolation: true, markup: false, endTag: lower, decode: true });
      }
    }
  }

  private isEndTagOf(name: string): boolean {
    if (!this.startsWith('</')) return false;
    const after = this.pos + 2 + name.length;
    if (this.source.slice(this.pos + 2, after).toLowerCase() !== name) return false;
    const next = this.code(after);
    return Number.isNaN(next) || next === CH.gt || isWhitespace(next) || next === CH.slash;
  }

  private lexAttribute(): void {
    const start = this.pos;
    while (this.pos < this.source.length) {
      const ch = this.code();
      if (
        isWhitespace(ch) ||
        ch === CH.eq ||
        ch === CH.gt ||
        ch === CH.lt ||
        ch === CH.dq ||
        ch === CH.sq
      )
        break;
      if (ch === CH.slash && this.code(this.pos + 1) === CH.gt) break;
      this.pos++;
    }
    const name = this.source.slice(start, this.pos);
    const nameSpan = span(start, this.pos);

    // Look past whitespace for '='.
    let probe = this.pos;
    while (probe < this.source.length && isWhitespace(this.code(probe))) probe++;
    if (this.code(probe) !== CH.eq) {
      this.tokens.push({
        type: 'Attribute',
        name,
        nameSpan,
        value: null,
        valueSpan: null,
        span: nameSpan,
      });
      return;
    }
    this.pos = probe + 1;
    this.skipWhitespace();

    const quote = this.code();
    if (quote === CH.dq || quote === CH.sq) {
      const valueStart = this.pos + 1;
      const end = this.source.indexOf(String.fromCharCode(quote), valueStart);
      if (end === -1) {
        this.sink.error(
          Code.InvalidAttribute,
          `Unterminated value of attribute '${name}'.`,
          span(this.pos, this.source.length),
        );
        const value = this.decodeAttributeValue(valueStart, this.source.length);
        this.tokens.push({
          type: 'Attribute',
          name,
          nameSpan,
          value,
          valueSpan: span(valueStart, this.source.length),
          span: span(start, this.source.length),
        });
        this.pos = this.source.length;
        return;
      }
      const value = this.decodeAttributeValue(valueStart, end);
      this.pos = end + 1;
      this.tokens.push({
        type: 'Attribute',
        name,
        nameSpan,
        value,
        valueSpan: span(valueStart, end),
        span: span(start, this.pos),
      });
      return;
    }

    const valueStart = this.pos;
    while (this.pos < this.source.length) {
      const ch = this.code();
      if (isWhitespace(ch) || ch === CH.gt || ch === CH.lt) break;
      if (ch === CH.slash && this.code(this.pos + 1) === CH.gt) break;
      this.pos++;
    }
    if (this.pos === valueStart) {
      this.sink.error(
        Code.InvalidAttribute,
        `Attribute '${name}' has '=' but no value.`,
        span(start, this.pos),
      );
    }
    const value = this.decodeAttributeValue(valueStart, this.pos);
    this.tokens.push({
      type: 'Attribute',
      name,
      nameSpan,
      value,
      valueSpan: span(valueStart, this.pos),
      span: span(start, this.pos),
    });
  }

  /** Decodes entities in an attribute value, reporting unknown ones. */
  private decodeAttributeValue(from: number, to: number): DecodedText {
    return this.decodeRange(from, to, true);
  }

  /** Recovery helper after a stray '=': skip a following value. */
  private skipAttributeValue(): void {
    this.skipWhitespace();
    const quote = this.code();
    if (quote === CH.dq || quote === CH.sq) {
      const end = this.source.indexOf(String.fromCharCode(quote), this.pos + 1);
      this.pos = end === -1 ? this.source.length : end + 1;
    }
  }

  private lexClosingTag(): void {
    const start = this.pos;
    this.pos += 2;
    const name = this.readTagName();
    this.skipWhitespace();
    if (name === '' || this.code() !== CH.gt) {
      this.sink.error(
        Code.InvalidClosingTag,
        name === ''
          ? "Invalid closing tag: expected a tag name after '</'."
          : `Invalid closing tag </${name}>: expected '>'.`,
        span(start, this.pos),
      );
      // Skip to the next '>' on this tag, if any, to resynchronize.
      const gt = this.source.indexOf('>', this.pos);
      const lt = this.source.indexOf('<', this.pos);
      if (gt !== -1 && (lt === -1 || gt < lt)) this.pos = gt + 1;
      if (name === '') return;
    } else {
      this.pos++;
    }
    this.tokens.push({ type: 'TagClose', name, span: span(start, this.pos) });
  }

  // -------------------------------------------------------------------------
  // Blocks and @let
  // -------------------------------------------------------------------------

  private readWord(): string {
    const start = this.pos;
    while (this.pos < this.source.length && isAsciiLetter(this.code())) this.pos++;
    return this.source.slice(start, this.pos);
  }

  private lexBlockStart(): void {
    const start = this.pos;
    this.pos++; // @
    let name = this.readWord();
    let nameEnd = this.pos;

    if (name === 'let') {
      this.lexLet(start);
      return;
    }

    // `@else if` is a single block name.
    if (name === 'else') {
      const save = this.pos;
      this.skipWhitespace();
      if (this.startsWith('if') && !isIdentifierPart(this.code(this.pos + 2))) {
        this.pos += 2;
        name = 'else if';
        nameEnd = this.pos;
      } else {
        this.pos = save;
      }
    }
    const nameSpan = span(start, nameEnd);

    this.skipWhitespace();
    let parameters: DecodedText | null = null;
    if (this.code() === CH.lparen) {
      const paramStart = this.pos + 1;
      const end = scanExpressionEnd(this.source, paramStart, ')');
      if (end === -1) {
        this.sink.error(
          Code.IncompleteBlock,
          `Unterminated parameters of @${name}: missing ')'.`,
          span(start, Math.min(this.source.length, paramStart)),
        );
        this.skipToLineEnd();
        return;
      }
      parameters = verbatim(this.source.slice(paramStart, end), paramStart);
      this.pos = end + 1;
      this.skipWhitespace();
    }

    if (this.code() !== CH.lbrace) {
      this.sink.error(
        Code.IncompleteBlock,
        `Block @${name} must be followed by '{'.`,
        span(start, this.pos),
        "If you meant a literal '@', write '&#64;'.",
      );
      return;
    }
    this.pos++;
    this.tokens.push({
      type: 'BlockOpen',
      name,
      nameSpan,
      parameters,
      span: span(start, this.pos),
    });
  }

  private skipToLineEnd(): void {
    while (this.pos < this.source.length && this.code() !== 10) this.pos++;
  }

  private lexLet(start: number): void {
    this.skipWhitespace();
    const nameStart = this.pos;
    if (!isIdentifierStart(this.code())) {
      this.sink.error(
        Code.InvalidLet,
        '@let must be followed by a name.',
        span(start, this.pos),
        "Write '@let name = expression;'.",
      );
      return;
    }
    while (this.pos < this.source.length && isIdentifierPart(this.code())) this.pos++;
    const name = this.source.slice(nameStart, this.pos);
    const nameSpan = span(nameStart, this.pos);
    this.skipWhitespace();
    if (this.code() !== CH.eq) {
      this.sink.error(
        Code.InvalidLet,
        `@let ${name} must be followed by '='.`,
        span(start, this.pos),
        "Write '@let name = expression;'.",
      );
      return;
    }
    this.pos++;
    const valueStart = this.pos;
    const end = scanExpressionEnd(this.source, valueStart, ';');
    if (end === -1) {
      this.sink.error(
        Code.InvalidLet,
        `@let ${name} is missing a terminating ';'.`,
        span(start, this.source.length),
      );
      this.pos = this.source.length;
      return;
    }
    this.tokens.push({
      type: 'Let',
      name,
      nameSpan,
      value: this.decodeRange(valueStart, end),
      span: span(start, end + 1),
    });
    this.pos = end + 1;
  }
}

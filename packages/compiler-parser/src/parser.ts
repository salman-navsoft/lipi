/**
 * Template parser: builds the template AST from the token stream.
 *
 * - Elements must be closed explicitly (except void elements); there are no
 *   HTML-style implied end tags. Self-closing `<x />` is allowed for void,
 *   custom (`a-b`), namespaced and SVG/MathML elements.
 * - Blocks (`@if`, `@for`, `@switch`, …) nest with elements but may not be
 *   crossed by a closing tag.
 * - Connected blocks (`@else`, `@else if`, `@empty`) must directly follow
 *   their primary block (whitespace and comments in between are dropped);
 *   `@case`/`@default` must be direct children of `@switch`.
 *
 * Never throws: invalid input yields diagnostics plus a best-effort AST.
 */
import type {
  BoundAttribute,
  BoundEvent,
  Comment,
  Element,
  Expression,
  ForBlock,
  ForEmpty,
  IfBlock,
  IfBranch,
  Reference,
  Span,
  StructuralAttribute,
  SwitchBlock,
  SwitchCase,
  TemplateNode,
  TextAttribute,
  TwoWayBinding,
  Variable,
} from '@lipi-js/compiler-ast';
import { span } from '@lipi-js/compiler-ast';
import { classifyAttribute } from './attributes.js';
import {
  expectNoParameters,
  parseConditionParameters,
  parseForParameters,
  parseSingleExpression,
} from './block-parameters.js';
import { Code, type DiagnosticSink } from './diagnostics.js';
import { parseExpression } from './expression-parser.js';
import type { Token } from './lexer.js';

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

interface Frame {
  readonly type: 'root' | 'element' | 'block' | 'switch' | 'discard';
  readonly children: TemplateNode[];
  /** Lower-case element name or block name. */
  readonly name: string;
  /** Element tag or block header, for "unclosed" diagnostics. */
  readonly headerSpan: Span;
  /** Builds the node(s) once the frame closes at `end` (`endTag` for explicit element ends). */
  readonly close: (end: number, endTag: Span | null) => void;
  /** For `switch` frames: the block that `@case`/`@default` attach to. */
  readonly switchBlock?: Mutable<SwitchBlock>;
}

type TokenOf<T extends Token['type']> = Extract<Token, { type: T }>;

export function parseTokens(tokens: readonly Token[], sink: DiagnosticSink): TemplateNode[] {
  return new TemplateParser(tokens, sink).parse();
}

class TemplateParser {
  private index = 0;
  private readonly root: Frame;
  private readonly stack: Frame[];
  private readonly tokens: readonly Token[];
  private readonly sink: DiagnosticSink;

  constructor(tokens: readonly Token[], sink: DiagnosticSink) {
    this.tokens = tokens;
    this.sink = sink;
    this.root = {
      type: 'root',
      children: [],
      name: '',
      headerSpan: span(0, 0),
      close: () => undefined,
    };
    this.stack = [this.root];
  }

  parse(): TemplateNode[] {
    for (;;) {
      const tok = this.tokens[this.index] as Token;
      switch (tok.type) {
        case 'EOF':
          this.closeAllAtEof(tok.span.start);
          return this.root.children;
        case 'Text':
        case 'Interpolation':
          this.parseTextRun();
          continue;
        case 'Comment':
          this.append({ kind: 'Comment', value: tok.value, span: tok.span } satisfies Comment);
          break;
        case 'TagOpenStart':
          this.parseElementStart(tok);
          continue;
        case 'TagClose':
          this.parseElementEnd(tok);
          break;
        case 'BlockOpen':
          this.parseBlockOpen(tok);
          break;
        case 'BlockClose':
          this.parseBlockClose(tok);
          break;
        case 'Let':
          this.append({
            kind: 'LetDeclaration',
            name: tok.name,
            nameSpan: tok.nameSpan,
            value: parseExpression(tok.value, 'binding', this.sink),
            span: tok.span,
          });
          break;
        case 'Attribute':
        case 'TagOpenEnd':
          // Only reachable after a malformed start tag; already reported.
          break;
      }
      this.index++;
    }
  }

  private get top(): Frame {
    return this.stack[this.stack.length - 1] as Frame;
  }

  private append(node: TemplateNode): void {
    const frame = this.top;
    if (frame.type === 'switch') {
      const ignorable =
        node.kind === 'Comment' || (node.kind === 'Text' && node.value.trim() === '');
      if (!ignorable) {
        this.sink.error(
          Code.InvalidSwitchContent,
          'Only @case and @default blocks are allowed directly inside @switch.',
          node.span,
        );
      }
      return;
    }
    frame.children.push(node);
  }

  // ---------------------------------------------------------------------------
  // Text
  // ---------------------------------------------------------------------------

  /** Merges adjacent Text and Interpolation tokens into one node. */
  private parseTextRun(): void {
    const strings: string[] = [];
    const expressions: Expression[] = [];
    let current = '';
    const start = (this.tokens[this.index] as Token).span.start;
    let end = start;
    for (;;) {
      const tok = this.tokens[this.index] as Token;
      if (tok.type === 'Text') {
        current += tok.text.text;
      } else if (tok.type === 'Interpolation') {
        strings.push(current);
        current = '';
        expressions.push(parseExpression(tok.expression, 'binding', this.sink));
      } else {
        break;
      }
      end = tok.span.end;
      this.index++;
    }
    strings.push(current);
    const nodeSpan = span(start, end);
    if (expressions.length === 0) {
      this.append({ kind: 'Text', value: current, span: nodeSpan });
    } else {
      this.append({
        kind: 'BoundText',
        value: { kind: 'Interpolation', strings, expressions, span: nodeSpan },
        span: nodeSpan,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Elements
  // ---------------------------------------------------------------------------

  private isForeignContext(name: string): boolean {
    const lower = name.toLowerCase();
    if (lower === 'svg' || lower === 'math') return true;
    return this.stack.some((f) => f.type === 'element' && (f.name === 'svg' || f.name === 'math'));
  }

  private parseElementStart(start: TokenOf<'TagOpenStart'>): void {
    this.index++;
    const attributes: TextAttribute[] = [];
    const inputs: BoundAttribute[] = [];
    const outputs: BoundEvent[] = [];
    const twoWayBindings: TwoWayBinding[] = [];
    const references: Reference[] = [];
    const structural: StructuralAttribute[] = [];
    const seen = new Set<string>();

    let tok = this.tokens[this.index] as Token;
    while (tok.type === 'Attribute') {
      if (seen.has(tok.name)) {
        this.sink.error(
          Code.DuplicateAttribute,
          `Duplicate attribute '${tok.name}' on <${start.name}>.`,
          tok.nameSpan,
        );
      } else {
        seen.add(tok.name);
        const attr = classifyAttribute(tok, this.sink);
        switch (attr?.kind) {
          case 'TextAttribute':
            attributes.push(attr);
            break;
          case 'BoundAttribute':
            inputs.push(attr);
            break;
          case 'BoundEvent':
            outputs.push(attr);
            break;
          case 'TwoWayBinding':
            twoWayBindings.push(attr);
            break;
          case 'Reference':
            references.push(attr);
            break;
          case 'StructuralAttribute':
            structural.push(attr);
            break;
          case undefined:
            break;
        }
      }
      this.index++;
      tok = this.tokens[this.index] as Token;
    }

    // The lexer always emits TagOpenEnd after a TagOpenStart's attributes.
    const endTok = tok as TokenOf<'TagOpenEnd'>;
    this.index++;
    const name = start.name;
    const lower = name.toLowerCase();
    const startTagSpan = span(start.span.start, endTok.span.end);

    if (structural.length > 1) {
      this.sink.error(
        Code.InvalidBinding,
        `An element can have only one structural directive ('*${(structural[1] as StructuralAttribute).name}').`,
        (structural[1] as StructuralAttribute).nameSpan,
        'Wrap the element in an <ng-container> or use @if/@for blocks.',
      );
    }

    const isVoid = VOID_ELEMENTS.has(lower);
    if (
      endTok.selfClosing &&
      !isVoid &&
      !name.includes('-') &&
      !name.includes(':') &&
      !this.isForeignContext(name)
    ) {
      this.sink.error(
        Code.InvalidSelfClosing,
        `<${name} /> cannot be self-closed: only void, custom (with '-') and SVG/MathML elements can.`,
        startTagSpan,
        `Write <${name}></${name}> instead.`,
      );
    }

    const scriptForbidden = lower === 'script';
    if (scriptForbidden) {
      this.sink.error(
        Code.ScriptNotAllowed,
        '<script> elements are not allowed in templates.',
        startTagSpan,
        'Load scripts from the application code instead.',
      );
    }

    const build = (children: TemplateNode[], end: number, endTagSpan: Span | null): Element => {
      const element: Element = {
        kind: 'Element',
        name,
        attributes,
        inputs,
        outputs,
        twoWayBindings,
        references,
        structural: [],
        children,
        span: span(start.span.start, end),
        startTagSpan,
        endTagSpan,
        nameSpan: start.nameSpan,
        selfClosing: endTok.selfClosing,
      };
      const star = structural[0];
      if (star === undefined) return element;
      // *dir="…" → <ng-template [dir…] let-…><element/></ng-template>
      return {
        kind: 'Element',
        name: 'ng-template',
        attributes: [...star.variables],
        inputs: [...star.inputs],
        outputs: [],
        twoWayBindings: [],
        references: [],
        structural: [star],
        children: [element],
        span: element.span,
        startTagSpan: star.span,
        endTagSpan: null,
        nameSpan: star.nameSpan,
        selfClosing: false,
      };
    };

    if (isVoid || endTok.selfClosing) {
      if (!scriptForbidden) this.append(build([], startTagSpan.end, null));
      return;
    }

    const children: TemplateNode[] = [];
    this.stack.push({
      type: 'element',
      children,
      name: lower,
      headerSpan: startTagSpan,
      close: (end, endTagSpan) => {
        if (!scriptForbidden) this.append(build(children, end, endTagSpan));
      },
    });
  }

  private parseElementEnd(tok: TokenOf<'TagClose'>): void {
    const lower = tok.name.toLowerCase();
    if (VOID_ELEMENTS.has(lower)) {
      this.sink.error(
        Code.VoidClosingTag,
        `<${lower}> is a void element and cannot have a closing tag.`,
        tok.span,
        `Remove </${tok.name}>.`,
      );
      return;
    }

    // Find the matching open element, without crossing a block.
    let blockedBy: Frame | null = null;
    let matchIndex = -1;
    for (let i = this.stack.length - 1; i > 0; i--) {
      const frame = this.stack[i] as Frame;
      if (frame.type === 'element' && frame.name === lower) {
        matchIndex = i;
        break;
      }
      if (frame.type !== 'element') blockedBy ??= frame;
    }

    if (matchIndex === -1) {
      this.sink.error(
        Code.UnexpectedClosingTag,
        `Unexpected closing tag </${tok.name}>: no matching open element.`,
        tok.span,
      );
      return;
    }
    if (blockedBy !== null) {
      this.sink.error(
        Code.ClosingTagCrossesBlock,
        `Closing tag </${tok.name}> cannot close an element opened outside the @${blockedBy.name} block.`,
        tok.span,
        'Elements and blocks must be properly nested.',
      );
      return;
    }

    // Elements opened after the match are unclosed.
    while (this.stack.length - 1 > matchIndex) {
      const frame = this.stack.pop() as Frame;
      this.sink.error(
        Code.UnclosedElement,
        `Unclosed element <${frame.name}>.`,
        frame.headerSpan,
        `Add </${frame.name}> before </${tok.name}>.`,
      );
      frame.close(tok.span.start, null);
    }
    const frame = this.stack.pop() as Frame;
    frame.close(tok.span.end, tok.span);
  }

  // ---------------------------------------------------------------------------
  // Blocks
  // ---------------------------------------------------------------------------

  /** Pushes a frame whose children are discarded (after an error). */
  private pushDiscard(name: string, header: Span): void {
    this.stack.push({
      type: 'discard',
      children: [],
      name,
      headerSpan: header,
      close: () => undefined,
    });
  }

  /** Last sibling that is not whitespace text or a comment; drops those in between. */
  private takePreviousBlock(): TemplateNode | undefined {
    const siblings = this.top.children;
    let i = siblings.length - 1;
    while (i >= 0) {
      const node = siblings[i] as TemplateNode;
      if (node.kind === 'Comment' || (node.kind === 'Text' && node.value.trim() === '')) i--;
      else break;
    }
    const prev = siblings[i];
    if (prev && (prev.kind === 'IfBlock' || prev.kind === 'ForBlock')) siblings.length = i + 1;
    return prev;
  }

  private parseBlockOpen(tok: TokenOf<'BlockOpen'>): void {
    const header = tok.span;
    const params = tok.parameters;
    const sink = this.sink;

    switch (tok.name) {
      case 'if': {
        const { condition, alias } = parseConditionParameters('if', params, header, sink);
        const block: Mutable<IfBlock> = { kind: 'IfBlock', branches: [], span: header };
        this.append(block);
        this.pushBranch(block, 'if', condition, alias, header);
        return;
      }
      case 'else':
      case 'else if': {
        const prev = this.top.type === 'switch' ? undefined : this.takePreviousBlock();
        const branches = prev?.kind === 'IfBlock' ? prev.branches : null;
        const last = branches?.[branches.length - 1];
        if (prev?.kind !== 'IfBlock' || last?.condition === null) {
          sink.error(
            Code.MisplacedConnectedBlock,
            last?.condition === null
              ? `@${tok.name} cannot follow an @else block.`
              : `@${tok.name} must directly follow an @if or @else if block.`,
            header,
          );
          this.pushDiscard(tok.name, header);
          return;
        }
        if (tok.name === 'else') {
          expectNoParameters('else', params, header, sink);
          this.pushBranch(prev, 'else', null, null, header);
        } else {
          const { condition, alias } = parseConditionParameters('else if', params, header, sink);
          this.pushBranch(prev, 'else if', condition, alias, header);
        }
        return;
      }
      case 'for': {
        const parsed = parseForParameters(params, header, sink);
        const block: Mutable<ForBlock> = {
          kind: 'ForBlock',
          item: parsed.item,
          expression: parsed.expression,
          track: parsed.track,
          contextVariables: parsed.contextVariables,
          children: [],
          empty: null,
          span: header,
        };
        this.append(block);
        const children: TemplateNode[] = [];
        this.stack.push({
          type: 'block',
          children,
          name: 'for',
          headerSpan: header,
          close: (end) => {
            block.children = children;
            block.span = span(header.start, end);
          },
        });
        return;
      }
      case 'empty': {
        const prev = this.top.type === 'switch' ? undefined : this.takePreviousBlock();
        if (prev?.kind !== 'ForBlock' || prev.empty !== null) {
          sink.error(
            Code.MisplacedConnectedBlock,
            prev?.kind === 'ForBlock'
              ? '@for can only have one @empty block.'
              : '@empty must directly follow an @for block.',
            header,
          );
          this.pushDiscard('empty', header);
          return;
        }
        expectNoParameters('empty', params, header, sink);
        const block = prev as Mutable<ForBlock>;
        const children: TemplateNode[] = [];
        this.stack.push({
          type: 'block',
          children,
          name: 'empty',
          headerSpan: header,
          close: (end) => {
            block.empty = {
              kind: 'ForEmpty',
              children,
              span: span(header.start, end),
            } satisfies ForEmpty;
            block.span = span(block.span.start, end);
          },
        });
        return;
      }
      case 'switch': {
        const expression = parseSingleExpression('switch', params, header, sink);
        const block: Mutable<SwitchBlock> = {
          kind: 'SwitchBlock',
          expression,
          cases: [],
          span: header,
        };
        this.append(block);
        this.stack.push({
          type: 'switch',
          children: [],
          name: 'switch',
          headerSpan: header,
          switchBlock: block,
          close: (end) => {
            block.span = span(header.start, end);
          },
        });
        return;
      }
      case 'case':
      case 'default': {
        const block = this.top.switchBlock;
        if (block === undefined) {
          sink.error(
            Code.MisplacedConnectedBlock,
            `@${tok.name} must be placed directly inside an @switch block.`,
            header,
          );
          this.pushDiscard(tok.name, header);
          return;
        }
        let expression: Expression | null = null;
        if (tok.name === 'case') {
          expression = parseSingleExpression('case', params, header, sink);
        } else {
          expectNoParameters('default', params, header, sink);
          if (block.cases.some((c) => c.expression === null)) {
            sink.error(
              Code.InvalidSwitchContent,
              '@switch can only have one @default block.',
              header,
            );
          }
        }
        const children: TemplateNode[] = [];
        this.stack.push({
          type: 'block',
          children,
          name: tok.name,
          headerSpan: header,
          close: (end) => {
            (block.cases as SwitchCase[]).push({
              kind: 'SwitchCase',
              expression,
              children,
              span: span(header.start, end),
            });
          },
        });
        return;
      }
      default: {
        sink.error(
          Code.UnknownBlock,
          `Unknown block @${tok.name}.`,
          tok.nameSpan,
          "Supported blocks: @if, @else, @for, @empty, @switch, @case, @default, @let. For a literal '@', write '&#64;'.",
        );
        this.pushDiscard(tok.name, header);
      }
    }
  }

  private pushBranch(
    block: Mutable<IfBlock>,
    name: string,
    condition: Expression | null,
    alias: Variable | null,
    header: Span,
  ): void {
    const children: TemplateNode[] = [];
    this.stack.push({
      type: 'block',
      children,
      name,
      headerSpan: header,
      close: (end) => {
        (block.branches as IfBranch[]).push({
          kind: 'IfBranch',
          condition,
          alias,
          children,
          span: span(header.start, end),
        });
        block.span = span(block.span.start, end);
      },
    });
  }

  private parseBlockClose(tok: TokenOf<'BlockClose'>): void {
    let blockIndex = -1;
    for (let i = this.stack.length - 1; i > 0; i--) {
      const t = (this.stack[i] as Frame).type;
      if (t !== 'element') {
        blockIndex = i;
        break;
      }
    }
    if (blockIndex === -1) {
      this.sink.error(
        Code.UnexpectedBlockClose,
        "Unexpected '}': no block is open.",
        tok.span,
        "For a literal '}', write '&#125;'.",
      );
      return;
    }
    while (this.stack.length - 1 > blockIndex) {
      const frame = this.stack.pop() as Frame;
      this.sink.error(
        Code.UnclosedElement,
        `Unclosed element <${frame.name}>.`,
        frame.headerSpan,
        `Close <${frame.name}> before the end of the block.`,
      );
      frame.close(tok.span.start, null);
    }
    const frame = this.stack.pop() as Frame;
    frame.close(tok.span.end, null);
  }

  private closeAllAtEof(end: number): void {
    while (this.stack.length > 1) {
      const frame = this.stack.pop() as Frame;
      if (frame.type === 'element') {
        this.sink.error(
          Code.UnclosedElement,
          `Unclosed element <${frame.name}>.`,
          frame.headerSpan,
          `Add </${frame.name}>.`,
        );
      } else {
        this.sink.error(
          Code.UnclosedBlock,
          `Unclosed block @${frame.name}: missing '}'.`,
          frame.headerSpan,
        );
      }
      frame.close(end, null);
    }
  }
}

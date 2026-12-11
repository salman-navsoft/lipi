/**
 * Template type-checking.
 *
 * For every component, a _type-check block_ is generated: a static method
 * added to the component class, in a virtual copy of its file, that
 * restates the template as TypeScript (expressions against `ɵctx`, the
 * component instance; blocks as `if`/`for`/`switch`; bindings as checked
 * assignments). The whole project is then type-checked with the TypeScript
 * compiler, and errors inside a type-check block are mapped back to the
 * template expression they came from.
 *
 * The method lives inside the class, so templates can use private and
 * protected members, as compiled templates do at runtime. The blocks are
 * only type-checked, never emitted or run.
 */
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import {
  SourceFile,
  type Diagnostic,
  type Element,
  type Expression,
  type ForBlock,
  type IfBranch,
  type Span,
  type TemplateNode,
} from '@lipi-js/compiler-ast';
import type { LocalSymbol, ScopeComponent, TemplateAnalysis } from '@lipi-js/compiler-analysis';
import {
  analyzeFile,
  type AnalyzedComponent,
  type CompileOptions,
  type CompilerDiagnostic,
  type CompilerHost,
} from './compile.js';
import { readPackageMetadataFile } from './vite.js';

/** Error code of type errors found in templates. */
export const TEMPLATE_TYPE_ERROR = 'LIPI-2030';

/** Options for `checkProject()`. */
export interface CheckProjectOptions extends CompileOptions {
  /** Path of the project's `tsconfig.json`. */
  readonly project: string;
  /**
   * Also return the compiler's own template errors (syntax, unknown elements,
   * …), as `compileFile()` reports them. Default: true.
   */
  readonly includeCompilerErrors?: boolean;
}

/** The result of `checkProject()`. */
export interface CheckProjectResult {
  /** TypeScript errors, template type errors and (optionally) compiler errors. */
  readonly diagnostics: CompilerDiagnostic[];
  /** Number of TypeScript files checked. */
  readonly files: number;
  /** Number of component templates type-checked. */
  readonly templates: number;
}

// ---------------------------------------------------------------------------
// Generated code with source mappings
// ---------------------------------------------------------------------------

/** A range of generated code, in offsets relative to its `Code`, that came from `span`. */
export type Mapping = readonly [start: number, end: number, span: Span];

/** Generated text plus the template spans its parts came from. */
class Code {
  text = '';
  readonly maps: Mapping[] = [];

  add(...parts: readonly (string | Code)[]): this {
    for (const part of parts) {
      if (typeof part === 'string') {
        this.text += part;
      } else {
        const offset = this.text.length;
        for (const [s, e, span] of part.maps) this.maps.push([s + offset, e + offset, span]);
        this.text += part.text;
      }
    }
    return this;
  }
}

/** `parts` as one Code, mapped as a whole to `span`. */
function mapped(span: Span, ...parts: readonly (string | Code)[]): Code {
  const code = new Code().add(...parts);
  code.maps.push([0, code.text.length, span]);
  return code;
}

const code = (...parts: readonly (string | Code)[]): Code => new Code().add(...parts);

// ---------------------------------------------------------------------------
// Type-check block generation
// ---------------------------------------------------------------------------

const FOR_CONTEXT_TYPES: Readonly<Record<string, string>> = {
  $index: 'number',
  $count: 'number',
  $first: 'boolean',
  $last: 'boolean',
  $even: 'boolean',
  $odd: 'boolean',
};

/** Type of an instance of the class that `localName` (a value expression) refers to. */
const instanceType = (c: ScopeComponent): string => `InstanceType<typeof ${c.localName}>`;

class BlockBuilder {
  private next = 0;
  /** Names of template locals, by the AST node that declares them. */
  private readonly names = new Map<object, string>();
  private readonly forContext = new Map<ForBlock, Map<string, string>>();

  private readonly analysis: TemplateAnalysis;

  constructor(analysis: TemplateAnalysis) {
    this.analysis = analysis;
  }

  /** Template names of the generated locals, to make messages readable. */
  readonly display = new Map<string, string>();

  private id(prefix: string, display: string): string {
    const name = `ɵ${prefix}${String(this.next++)}`;
    this.display.set(name, display);
    return name;
  }

  // ---- Expressions --------------------------------------------------------

  private local(symbol: LocalSymbol): string | undefined {
    switch (symbol.kind) {
      case 'let':
      case 'ref':
        return this.names.get(symbol.decl);
      case 'for-item':
        return this.names.get(symbol.block);
      case 'for-context':
        return this.forContext.get(symbol.block)?.get(symbol.variable);
      case 'if-alias':
        return this.names.get(symbol.branch);
      case 'template-var':
        return this.names.get(symbol.attr);
      case 'event':
        return '$event';
      case 'arrow-param':
        return symbol.name;
    }
  }

  expr(e: Expression): Code {
    switch (e.kind) {
      case 'Empty':
        return mapped(e.span, 'undefined');
      case 'Literal':
        return mapped(
          e.span,
          e.value === undefined
            ? 'undefined'
            : typeof e.value === 'string'
              ? JSON.stringify(e.value)
              : String(e.value),
        );
      case 'This':
        return mapped(e.span, 'ɵctx');
      case 'PropertyRead': {
        const name = mapped(e.nameSpan, e.name);
        if (e.receiver === null) {
          const symbol = this.analysis.symbols.get(e);
          if (symbol === undefined) return mapped(e.span, 'ɵctx.', name);
          return mapped(e.span, this.local(symbol) ?? '(null as any)');
        }
        return mapped(e.span, this.expr(e.receiver), e.optional ? '?.' : '.', name);
      }
      case 'KeyedRead':
        return mapped(
          e.span,
          this.expr(e.receiver),
          e.optional ? '?.[' : '[',
          this.expr(e.key),
          ']',
        );
      case 'Call':
        return mapped(
          e.span,
          this.expr(e.callee),
          e.optional ? '?.(' : '(',
          this.list(e.args),
          ')',
        );
      case 'Unary':
        return mapped(
          e.span,
          '(',
          e.operator,
          e.operator === 'typeof' ? ' ' : '',
          this.expr(e.operand),
          ')',
        );
      case 'Binary':
        return mapped(e.span, '(', this.expr(e.left), ` ${e.operator} `, this.expr(e.right), ')');
      case 'Conditional':
        return mapped(
          e.span,
          '(',
          this.expr(e.condition),
          ' ? ',
          this.expr(e.whenTrue),
          ' : ',
          this.expr(e.whenFalse),
          ')',
        );
      case 'NonNull':
        return mapped(e.span, '(', this.expr(e.expression), ')!');
      case 'Array':
        return mapped(e.span, '[', this.list(e.elements), ']');
      case 'Object': {
        const out = code('({ ');
        e.entries.forEach((entry, i) => {
          if (i > 0) out.add(', ');
          out.add(JSON.stringify(entry.key), ': ', this.expr(entry.value));
        });
        return mapped(e.span, out, ' })');
      }
      case 'Arrow':
        return mapped(
          e.span,
          '((',
          e.params.map((p) => p.name).join(', '),
          ') => ',
          this.expr(e.body),
          ')',
        );
      case 'Assignment':
        return mapped(e.span, '(', this.expr(e.target), ' = ', this.expr(e.value), ')');
      case 'Sequence':
        return mapped(e.span, '(', this.list(e.expressions), ')');
      case 'Interpolation':
        return mapped(e.span, 'ɵlipiStr(', this.list(e.expressions), ')');
      case 'Pipe': {
        const pipe = this.analysis.pipes.get(e);
        if (pipe === undefined) return mapped(e.span, '(null as any)'); // reported by analysis
        return mapped(
          e.span,
          mapped(e.nameSpan, `ɵlipiInstance(${pipe.localName}).transform`),
          '(',
          this.list([e.input, ...e.args]),
          ')',
        );
      }
    }
  }

  private list(items: readonly Expression[]): Code {
    const out = code();
    items.forEach((item, i) => {
      if (i > 0) out.add(', ');
      out.add(this.expr(item));
    });
    return out;
  }

  /** Event handler and other statement lists: one statement per sequence item. */
  private statements(e: Expression): Code {
    const items = e.kind === 'Sequence' ? e.expressions : [e];
    const out = code();
    for (const item of items) out.add(this.expr(item), '; ');
    return out;
  }

  // ---- Template nodes -----------------------------------------------------

  /** A view: its references are declared first, as they can be used anywhere in it. */
  view(nodes: readonly TemplateNode[], prelude?: Code): Code {
    const out = code('{\n');
    if (prelude) out.add(prelude);
    for (const el of referencingElements(nodes)) {
      for (const ref of el.references) {
        const name = this.id('r', ref.name);
        this.names.set(ref, name);
        out.add(
          'const ',
          mapped(ref.nameSpan, name),
          ' = ',
          mapped(ref.span, this.referenceValue(el, ref.value)),
          ';\n',
        );
      }
    }
    for (const node of nodes) out.add(this.node(node));
    return out.add('}\n');
  }

  private referenceValue(el: Element, exportAs: string): string {
    const dirs = this.analysis.directives.get(el) ?? [];
    const dir = exportAs === '' ? undefined : dirs.find((d) => d.meta.exportAs === exportAs);
    if (dir) return `ɵlipiInstance(${dir.localName})`;
    if (el.name === 'ng-template') return 'ɵlipiTemplateRef()';
    const component = this.analysis.components.get(el);
    if (component) return `ɵlipiInstance(${component.localName})`;
    return `ɵlipiElement(${JSON.stringify(el.name.toLowerCase())})`;
  }

  private node(node: TemplateNode): Code {
    switch (node.kind) {
      case 'Text':
      case 'Comment':
        return code();
      case 'BoundText': {
        const out = code();
        for (const e of node.value.expressions) out.add('void ', this.expr(e), ';\n');
        return out;
      }
      case 'LetDeclaration': {
        const name = this.id('l', node.name);
        this.names.set(node, name);
        return code('const ', mapped(node.nameSpan, name), ' = ', this.expr(node.value), ';\n');
      }
      case 'IfBlock':
        return this.ifBranches(node.branches, 0);
      case 'ForBlock':
        return this.forBlock(node);
      case 'SwitchBlock': {
        const out = code('switch (', this.expr(node.expression), ') {\n');
        for (const c of node.cases) {
          out.add(
            c.expression === null ? 'default: ' : code('case ', this.expr(c.expression), ': '),
          );
          out.add(this.view(c.children), 'break;\n');
        }
        return out.add('}\n');
      }
      case 'Element':
        return this.element(node);
    }
  }

  private ifBranches(branches: readonly IfBranch[], index: number): Code {
    const branch = branches[index];
    if (branch === undefined) return code('{}\n');
    if (branch.condition === null) return this.view(branch.children);
    const rest =
      index + 1 < branches.length
        ? code(' else ', this.ifBranches(branches, index + 1))
        : code('\n');
    if (branch.alias === null) {
      return code('if (', this.expr(branch.condition), ') ', this.view(branch.children), rest);
    }
    // `const` keeps the narrowed type, also inside event handlers.
    const name = this.id('a', branch.alias.name);
    this.names.set(branch, name);
    return code(
      `{\nconst ${name} = `,
      this.expr(branch.condition),
      `;\nif (${name}) `,
      this.view(branch.children),
      rest,
      '}\n',
    );
  }

  private forBlock(block: ForBlock): Code {
    const item = this.id('i', block.item.name);
    this.names.set(block, item);
    const context = new Map<string, string>();
    this.forContext.set(block, context);
    const prelude = code();
    for (const [variable, type] of Object.entries(FOR_CONTEXT_TYPES)) {
      const name = this.id('c', variable);
      context.set(variable, name);
      prelude.add(`const ${name}: ${type} = null!;\n`);
    }
    prelude.add('void ', this.expr(block.track), ';\n');
    const out = code(
      'for (const ',
      mapped(block.item.span, item),
      ' of ɵlipiIterable(',
      this.expr(block.expression),
      ')) ',
      this.view(block.children, prelude),
    );
    if (block.empty) out.add(this.view(block.empty.children));
    return out;
  }

  private element(el: Element): Code {
    const out = code();
    const match = this.analysis.components.get(el) ?? null;
    const consumers = [...(match ? [match] : []), ...(this.analysis.directives.get(el) ?? [])];
    const inputOf = (name: string) =>
      consumers.flatMap((c) => {
        const input = c.meta.inputs.get(name);
        return input ? [`ɵlipiInput<${instanceType(c)}[${JSON.stringify(input.field)}]>`] : [];
      });

    for (const attr of el.attributes) {
      if (attr.name.startsWith('let-')) continue;
      for (const type of inputOf(attr.name)) {
        out.add(
          `ɵlipiCheck<${type}>(`,
          mapped(attr.valueSpan ?? attr.span, JSON.stringify(attr.value)),
          ');\n',
        );
      }
    }
    for (const b of el.inputs) {
      const types = b.type === 'property' ? inputOf(b.name) : [];
      if (types.length === 0) out.add('void ', this.expr(b.value), ';\n');
      for (const type of types) out.add(`ɵlipiCheck<${type}>(`, this.expr(b.value), ');\n');
    }
    for (const t of el.twoWayBindings) {
      const types = inputOf(t.name);
      if (types.length === 0) out.add('void ', this.expr(t.value), ';\n');
      for (const type of types) {
        out.add(
          `ɵlipiCheck<${type}>(`,
          mapped(t.value.span, 'ɵlipiUnwrap(', this.expr(t.value), ')'),
          ');\n',
        );
      }
      const output = this.outputType(consumers, `${t.name}Change`);
      if (output !== null) {
        out.add(mapped(t.span, 'ɵlipiSet(', this.expr(t.value), `, null! as ${output})`), ';\n');
      }
    }
    for (const o of el.outputs) {
      const domEvent = o.target !== null || o.modifiers.length > 0;
      const type =
        (domEvent ? null : this.outputType(consumers, o.name)) ?? domEventType(o.target, o.name);
      out.add(`(($event: ${type}) => { `, this.statements(o.handler), '});\n');
    }

    if (el.name === 'ng-template') {
      const prelude = code();
      for (const attr of el.attributes) {
        if (!attr.name.startsWith('let-')) continue;
        const name = this.id('t', attr.name.slice('let-'.length));
        this.names.set(attr, name);
        // Template context types are not known statically.
        prelude.add(`const ${name}: any = null;\n`);
      }
      out.add(this.view(el.children, prelude));
    } else {
      for (const child of el.children) out.add(this.node(child));
    }
    return out;
  }

  /** Type of `$event` of the first consumer declaring output `name`, or null if none does. */
  private outputType(consumers: readonly ScopeComponent[], name: string): string | null {
    const consumer = consumers.find((c) => c.meta.outputs.has(name));
    if (consumer === undefined) return null;
    const field = consumer.meta.outputFields?.get(name);
    return field === undefined
      ? 'any'
      : `ɵlipiOutput<${instanceType(consumer)}[${JSON.stringify(field)}]>`;
  }
}

function domEventType(target: 'window' | 'document' | null, name: string): string {
  const map =
    target === 'window'
      ? 'WindowEventMap'
      : target === 'document'
        ? 'DocumentEventMap'
        : 'HTMLElementEventMap';
  return `ɵlipiEvent<${map}, ${JSON.stringify(name)}>`;
}

/** Elements of one view (not inside nested blocks or templates) that declare references. */
function referencingElements(nodes: readonly TemplateNode[]): Element[] {
  const found: Element[] = [];
  const visit = (list: readonly TemplateNode[]): void => {
    for (const node of list) {
      if (node.kind !== 'Element') continue;
      if (node.references.length > 0) found.push(node);
      if (node.name !== 'ng-template') visit(node.children);
    }
  };
  visit(nodes);
  return found;
}

/** Declarations used by the type-check blocks, appended once per file. */
const HELPERS = `
import type {
  InputSignalWithTransform as ɵlipiInputSignal,
  ModelSignal as ɵlipiModelSignal,
  OutputEmitterRef as ɵlipiOutputEmitterRef,
  TemplateRef as ɵlipiTemplateRefType,
  WritableSignal as ɵlipiWritableSignal,
} from '@lipi-js/core';
type ɵlipiInput<F> = F extends ɵlipiInputSignal<any, infer W> ? W : F;
type ɵlipiOutput<F> =
  F extends ɵlipiOutputEmitterRef<infer T> ? T : F extends ɵlipiModelSignal<infer T> ? T : any;
type ɵlipiEvent<M, K extends string> = K extends keyof M ? M[K] : Event;
declare function ɵlipiCheck<T>(value: T): void;
declare function ɵlipiUnwrap<T>(value: T): T extends ɵlipiWritableSignal<infer V> ? V : T;
declare function ɵlipiSet<T>(target: T, value: T extends ɵlipiWritableSignal<infer V> ? V : T): void;
declare function ɵlipiStr(...values: unknown[]): string;
declare function ɵlipiInstance<C extends abstract new (...args: any) => any>(type: C): InstanceType<C>;
declare function ɵlipiTemplateRef(): ɵlipiTemplateRefType<any>;
declare function ɵlipiIterable<T>(items: Iterable<T> | null | undefined): Iterable<T>;
declare function ɵlipiElement<K extends string>(
  tag: K,
): K extends keyof HTMLElementTagNameMap
  ? HTMLElementTagNameMap[K]
  : K extends keyof SVGElementTagNameMap
    ? SVGElementTagNameMap[K]
    : HTMLElement;
`;

// ---------------------------------------------------------------------------
// Virtual files
// ---------------------------------------------------------------------------

/** A type-check block inserted into a file, in augmented-file offsets. */
export interface InsertedBlock {
  readonly start: number;
  readonly end: number;
  /** Ranges of the block (relative to `start`) and the template spans they came from. */
  readonly maps: readonly Mapping[];
  readonly template: SourceFile;
  /** The file that contains the template: the `.html` file, or the `.ts` file for inline templates. */
  readonly templateFile: string;
  /**
   * Offset of the template text in `templateFile` (0 for template files),
   * or null for an inline template whose offsets can't be mapped (escapes).
   */
  readonly templateOffset: number | null;
  /** Generated local name → template name. */
  readonly display: ReadonlyMap<string, string>;
}

/** A component file with its type-check blocks inserted. */
export interface AugmentedFile {
  readonly fileName: string;
  readonly original: string;
  readonly text: string;
  readonly blocks: readonly InsertedBlock[];
  /** Inserted ranges (blocks and helpers) in augmented-file offsets, in order. */
  readonly insertions: readonly (readonly [start: number, end: number])[];
}

/** Inserts one type-check block per analyzed component into `original`. */
export function augmentFile(
  fileName: string,
  original: string,
  components: readonly AnalyzedComponent[],
): AugmentedFile | null {
  const pieces: {
    at: number;
    block: Code;
    template: SourceFile;
    templateFile: string;
    templateOffset: number | null;
    display: ReadonlyMap<string, string>;
  }[] = [];
  components.forEach((c, i) => {
    const node = c.decl.node;
    if (!ts.isClassDeclaration(node) || node.name === undefined) return;
    const params = node.typeParameters?.length ?? 0;
    const self =
      params === 0
        ? c.decl.className
        : `${c.decl.className}<${Array(params).fill('any').join(', ')}>`;
    const builder = new BlockBuilder(c.analysis);
    const block = code(
      `\nstatic ɵlipiTypeCheck${String(i)}(ɵctx: ${self}): void `,
      builder.view(c.nodes),
    );
    // Before the class's closing brace.
    pieces.push({
      at: node.getEnd() - 1,
      block,
      template: c.templateSource,
      templateFile: c.decl.template?.kind === 'inline' ? fileName : c.templateSource.url,
      templateOffset: c.decl.template?.kind === 'inline' ? c.decl.template.start : 0,
      display: builder.display,
    });
  });
  if (pieces.length === 0) return null;
  pieces.sort((a, b) => a.at - b.at);

  let text = '';
  let consumed = 0;
  const blocks: InsertedBlock[] = [];
  const insertions: (readonly [number, number])[] = [];
  for (const piece of pieces) {
    text += original.slice(consumed, piece.at);
    consumed = piece.at;
    const start = text.length;
    text += piece.block.text;
    blocks.push({
      start,
      end: text.length,
      maps: piece.block.maps,
      template: piece.template,
      templateFile: piece.templateFile,
      templateOffset: piece.templateOffset,
      display: piece.display,
    });
    insertions.push([start, text.length]);
  }
  text += original.slice(consumed);
  const helpersStart = text.length;
  text += HELPERS;
  insertions.push([helpersStart, text.length]);
  return { fileName, original, text, blocks, insertions };
}

/** Maps an augmented-file offset outside insertions back to the original file. */
export function originalOffset(file: AugmentedFile, offset: number): number {
  let shift = 0;
  for (const [start, end] of file.insertions) {
    if (end <= offset) shift += end - start;
    else if (start < offset) return start - shift;
  }
  return offset - shift;
}

/** Maps an original-file offset to the augmented file. */
export function augmentedOffset(file: AugmentedFile, offset: number): number {
  let shift = 0;
  for (const [start, end] of file.insertions) {
    if (start - shift <= offset) shift += end - start;
    else break;
  }
  return offset + shift;
}

/**
 * The augmented-file offset that template offset `offset` was generated as:
 * exact for names (same length in both), otherwise the start of the
 * smallest generated range for the enclosing expression. Null if none.
 */
export function generatedOffset(block: InsertedBlock, offset: number): number | null {
  let best: Mapping | null = null;
  const spanSize = (m: Mapping) => m[2].end - m[2].start;
  for (const m of block.maps) {
    if (
      m[2].start <= offset &&
      offset <= m[2].end &&
      (best === null || spanSize(m) < spanSize(best))
    )
      best = m;
  }
  if (best === null) return null;
  const exact = best[1] - best[0] === spanSize(best);
  return block.start + best[0] + (exact ? offset - best[2].start : 0);
}

/** The smallest mapping covering [start, end) (or, failing that, containing start). */
export function bestMapping(maps: readonly Mapping[], start: number, end: number): Span | null {
  let best: Mapping | null = null;
  const size = (m: Mapping) => m[1] - m[0];
  for (const m of maps) {
    if (m[0] <= start && end <= m[1] && (best === null || size(m) < size(best))) best = m;
  }
  if (best === null) {
    for (const m of maps) {
      if (m[0] <= start && start < m[1] && (best === null || size(m) < size(best))) best = m;
    }
  }
  return best === null ? null : best[2];
}

/** Replaces generated names in a TypeScript message with what the template says. */
export function readable(message: string, display: ReadonlyMap<string, string>): string {
  return message
    .replace(/ɵctx\./g, '')
    .replace(/ɵctx\b/g, 'this')
    .replace(/ɵ[a-z]\d+/g, (name) => display.get(name) ?? name);
}

/** Diagnostics about unused or unreachable code: expected in generated blocks. */
export const IGNORED_IN_BLOCKS: ReadonlySet<number> = new Set([
  6133, 6138, 6192, 6196, 6198, 6199, 6205, 7027, 7028,
]);

// ---------------------------------------------------------------------------
// Project check
// ---------------------------------------------------------------------------

const nodeHost: CompilerHost = {
  readFile(fileName) {
    try {
      return readFileSync(fileName, 'utf8');
    } catch {
      return null;
    }
  },
  readPackageMetadata: readPackageMetadataFile,
};

function severityOf(category: ts.DiagnosticCategory): Diagnostic['severity'] {
  return category === ts.DiagnosticCategory.Error ? 'error' : 'warning';
}

/**
 * Type-checks a project: its TypeScript code and its component templates.
 * Returns diagnostics instead of throwing; template type errors have the
 * code `LIPI-2030` and point into the template.
 */
export function checkProject(options: CheckProjectOptions): CheckProjectResult {
  const diagnostics: CompilerDiagnostic[] = [];
  const configSource = (fileName: string) =>
    new SourceFile(nodeHost.readFile(fileName) ?? '', fileName);
  const fromTs = (d: ts.Diagnostic, source: SourceFile, start: number, end: number): void => {
    diagnostics.push({
      code: `TS${String(d.code)}`,
      message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
      severity: severityOf(d.category),
      span: { start, end },
      source,
    });
  };

  let configError: ts.Diagnostic | undefined;
  const config = ts.getParsedCommandLineOfConfigFile(
    options.project,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (d) => {
        configError = d;
      },
    },
  );
  if (config === undefined) {
    const d = configError;
    const source = configSource(options.project);
    if (d) fromTs(d, source, d.start ?? 0, (d.start ?? 0) + (d.length ?? 0));
    return { diagnostics, files: 0, templates: 0 };
  }

  const compileOptions: CompileOptions =
    options.preserveWhitespace === true ? { preserveWhitespace: true } : {};
  const augmented = new Map<string, AugmentedFile>();
  let templates = 0;
  for (const fileName of config.fileNames) {
    if (fileName.endsWith('.d.ts') || !/\.tsx?$/.test(fileName)) continue;
    const text = nodeHost.readFile(fileName);
    if (text === null || !text.includes('Component')) continue;
    const analyzed = analyzeFile(text, fileName, nodeHost, compileOptions);
    if (options.includeCompilerErrors !== false) diagnostics.push(...analyzed.diagnostics);
    templates += analyzed.components.length;
    const file = augmentFile(fileName, text, analyzed.components);
    if (file) augmented.set(fileName, file);
  }

  const host = ts.createCompilerHost(config.options, true);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
    const file = augmented.get(fileName);
    return file
      ? ts.createSourceFile(fileName, file.text, languageVersion, true)
      : getSourceFile(fileName, languageVersion, onError, shouldCreate);
  };
  const readFile = host.readFile.bind(host);
  host.readFile = (fileName) => augmented.get(fileName)?.text ?? readFile(fileName);

  const program = ts.createProgram({
    rootNames: config.fileNames,
    options: { ...config.options, noEmit: true },
    host,
    projectReferences: config.projectReferences ?? [],
    configFileParsingDiagnostics: ts.getConfigFileParsingDiagnostics(config),
  });

  const sources = new Map<string, SourceFile>();
  const sourceOf = (fileName: string, text: string): SourceFile => {
    let source = sources.get(fileName);
    if (source === undefined) {
      source = new SourceFile(text, fileName);
      sources.set(fileName, source);
    }
    return source;
  };
  const seen = new Set<string>();
  for (const d of ts.getPreEmitDiagnostics(program)) {
    const start = d.start ?? 0;
    const end = start + (d.length ?? 0);
    if (d.file === undefined) {
      fromTs(d, configSource(options.project), 0, 0);
      continue;
    }
    const file = augmented.get(d.file.fileName);
    if (file === undefined) {
      fromTs(d, sourceOf(d.file.fileName, d.file.text), start, end);
      continue;
    }
    const block = file.blocks.find((b) => b.start <= start && start < b.end);
    const inHelpers =
      block === undefined && file.insertions.some(([s, e]) => s <= start && start < e);
    if (block === undefined && !inHelpers) {
      fromTs(
        d,
        sourceOf(file.fileName, file.original),
        originalOffset(file, start),
        originalOffset(file, end),
      );
      continue;
    }
    if (IGNORED_IN_BLOCKS.has(d.code)) continue;
    const text = ts.flattenDiagnosticMessageText(d.messageText, '\n');
    const message = `${block ? readable(text, block.display) : text} (TS${String(d.code)})`;
    const span = block ? bestMapping(block.maps, start - block.start, end - block.start) : null;
    const key = `${block?.template.url ?? file.fileName}:${String(span?.start)}:${String(span?.end)}:${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (block && span) {
      diagnostics.push({
        code: TEMPLATE_TYPE_ERROR,
        message,
        severity: severityOf(d.category),
        span,
        source: block.template,
      });
    } else {
      // Not attributable to a template position: a bug in the generated block.
      diagnostics.push({
        code: TEMPLATE_TYPE_ERROR,
        message: `${message} This is probably a bug in LIPI's template type-checking; please report it.`,
        severity: severityOf(d.category),
        span: { start: 0, end: 0 },
        source: block?.template ?? sourceOf(file.fileName, file.original),
      });
    }
  }
  return { diagnostics, files: program.getRootFileNames().length, templates };
}

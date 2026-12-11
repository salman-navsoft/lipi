/**
 * DOM-target code generation: template AST (optimized and analyzed) →
 * JavaScript that uses the @lipi-js/runtime instructions.
 *
 * Each view becomes one static HTML string (cloned at runtime) plus code that
 * walks to the dynamic nodes with firstChild/nextSibling and attaches one
 * fine-grained instruction per dynamic part.
 */
import type {
  BoundAttribute,
  BoundEvent,
  Diagnostic,
  Element,
  Expression,
  ForBlock,
  IfBranch,
  Span,
  TemplateNode,
  TwoWayBinding,
} from '@lipi-js/compiler-ast';
import {
  securityContext,
  type LocalSymbol,
  type ScopeComponent,
  type TemplateAnalysis,
} from '@lipi-js/compiler-analysis';
import { isConstant, mergeTextAcrossLets } from '@lipi-js/compiler-optimizer';

export interface GenerateOptions {
  /** Used to name the render function and template constants. */
  readonly componentName: string;
  readonly analysis: TemplateAnalysis;
  /** Attribute added to every element for emulated style encapsulation, or null. */
  readonly scopeAttribute: string | null;
}

export interface GeneratedTemplate {
  /** Module-level JavaScript: template constants and the render function. */
  readonly code: string;
  /** Name of the render function declared in `code`: `(ctx, context) => Node`. */
  readonly renderName: string;
  /** Runtime instructions used; import each `name` as `$$name` from @lipi-js/runtime. */
  readonly runtimeImports: ReadonlySet<string>;
  /** Imports from @lipi-js/core used by the code (as `$$name`). */
  readonly coreImports: ReadonlySet<string>;
  readonly diagnostics: Diagnostic[];
}

const VOID = new Set([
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
const RAW_TEXT = new Set(['style', 'script']);
const KEY_EVENTS = new Set(['keydown', 'keyup', 'keypress']);
/** Attribute names whose DOM property has a different name. */
const ATTR_TO_PROPERTY: Readonly<Record<string, string>> = {
  class: 'className',
  for: 'htmlFor',
  readonly: 'readOnly',
  tabindex: 'tabIndex',
  maxlength: 'maxLength',
  minlength: 'minLength',
  colspan: 'colSpan',
  rowspan: 'rowSpan',
  contenteditable: 'contentEditable',
  formaction: 'formAction',
  novalidate: 'noValidate',
  autocomplete: 'autocomplete',
};
/** Elements that may not appear inside <p> (the HTML parser would close the <p>). */
const BLOCK_IN_P = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'details',
  'div',
  'dl',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'hr',
  'main',
  'menu',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'ul',
]);
const TABLE_STRUCTURE = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr']);

/** Elements the HTML parser keeps as children of table-structure elements. */
const TABLE_CHILDREN: Readonly<Record<string, ReadonlySet<string>>> = {
  table: new Set(['caption', 'colgroup', 'thead', 'tbody', 'tfoot', 'tr']),
  thead: new Set(['tr']),
  tbody: new Set(['tr']),
  tfoot: new Set(['tr']),
  tr: new Set(['td', 'th']),
};
/** Allowed anywhere in a table: they render as comments, or are inert. */
const TABLE_NEUTRAL = new Set(['ng-template', 'ng-container', 'ng-content', 'template', 'script']);

function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

const js = (value: unknown): string => (value === undefined ? 'undefined' : JSON.stringify(value));

/** A node of the static DOM of one view. */
interface HNode {
  readonly kind: 'element' | 'text' | 'anchor';
  readonly children: HNode[];
  /** Set if code needs a variable for this node. */
  needed: boolean;
  variable: string | null;
}

/** Code-level resolution of template symbols. */
interface Env {
  /** Declaration object → JS expression that reads it. */
  readonly names: Map<object, string>;
  /** @for block → row context variable (inside rows) or track parameters. */
  readonly rows: Map<ForBlock, { item: string; index: string; count: string | null }>;
  readonly parent: Env | null;
}

export function generateTemplate(
  nodes: readonly TemplateNode[],
  options: GenerateOptions,
): GeneratedTemplate {
  return new Generator(options).run(nodes);
}

class Generator {
  private readonly declarations: string[] = [];
  private readonly runtime = new Set<string>();
  private readonly core = new Set<string>();
  private readonly diagnostics: Diagnostic[] = [];
  private counter = 0;
  private readonly options: GenerateOptions;
  private readonly prefix: string;

  constructor(options: GenerateOptions) {
    this.options = options;
    this.prefix = options.componentName.replace(/[^\w$]/g, '_');
  }

  run(nodes: readonly TemplateNode[]): GeneratedTemplate {
    const renderName = `${this.prefix}_render`;
    const env: Env = { names: new Map(), rows: new Map(), parent: null };
    const body = this.view(nodes, env, '  ');
    this.declarations.push(`function ${renderName}($$ctx, $$c) {\n${body}\n}`);
    return {
      code: this.declarations.join('\n'),
      renderName,
      runtimeImports: this.runtime,
      coreImports: this.core,
      diagnostics: this.diagnostics,
    };
  }

  private rt(name: string): string {
    this.runtime.add(name);
    return `$$${name}`;
  }

  private id(base: string): string {
    return `$$${base}${String(++this.counter)}`;
  }

  private error(code: string, message: string, span: Span, hint?: string): void {
    this.diagnostics.push(
      hint === undefined
        ? { code, message, severity: 'error', span }
        : { code, message, severity: 'error', span, hint },
    );
  }

  // ---------------------------------------------------------------------------
  // Views
  // ---------------------------------------------------------------------------

  /** Returns the body of a function that builds the view and returns its root node. */
  private view(
    nodes: readonly TemplateNode[],
    parentEnv: Env,
    indent: string,
    injector = '$$c.injector',
    seed?: (env: Env) => void,
  ): string {
    const env: Env = { names: new Map(), rows: new Map(), parent: parentEnv };
    seed?.(env);
    // The namespace the view is inserted in: SVG or MathML markup is parsed in it.
    const viewNs = this.ns;
    const pipeDecls: string[] = [];
    this.pipeStack.push(pipeDecls);
    const ops: (() => string[])[] = [];
    const lets: (() => string[])[] = [];
    const components: (() => string[])[] = [];
    // TemplateRefs are hoisted: directives may reference later templates (`else other`).
    const templates: (() => string[])[] = [];

    const root: HNode = { kind: 'element', children: [], needed: false, variable: null };
    let html = '';

    const build = (
      list: readonly TemplateNode[],
      parent: HNode,
      parentElement: Element | null,
      inj: string,
    ): void => {
      for (const node of mergeTextAcrossLets(list)) {
        switch (node.kind) {
          case 'Text': {
            this.checkTextPlacement(node.value, parentElement, node.span);
            html +=
              parentElement && RAW_TEXT.has(parentElement.name.toLowerCase())
                ? node.value
                : escapeText(node.value);
            parent.children.push({ kind: 'text', children: [], needed: false, variable: null });
            break;
          }
          case 'BoundText': {
            this.checkTextPlacement('x', parentElement, node.span);
            html += ' ';
            const h: HNode = { kind: 'text', children: [], needed: true, variable: null };
            parent.children.push(h);
            const value = node.value;
            ops.push(() => {
              const parts =
                value.strings.length === 2 && value.strings[0] === '' && value.strings[1] === '';
              const code = parts
                ? this.expr(value.expressions[0] as Expression, env)
                : this.interpolation(value.strings, value.expressions, env);
              return [`${this.rt('bindText')}(${h.variable as string}, ${this.getter(code)});`];
            });
            break;
          }
          case 'Element':
            this.element(
              node,
              parent,
              parentElement,
              env,
              inj,
              indent,
              ops,
              components,
              templates,
              (s) => (html += s),
              build,
            );
            break;
          case 'LetDeclaration': {
            const variable = this.id('let');
            env.names.set(node, `${variable}()`);
            const value = node.value;
            this.core.add('computed');
            lets.push(() => [
              `const ${variable} = $$computed(${this.getter(this.expr(value, env))});`,
            ]);
            break;
          }
          case 'IfBlock':
          case 'ForBlock':
          case 'SwitchBlock': {
            html += '<!>';
            const h: HNode = { kind: 'anchor', children: [], needed: true, variable: null };
            parent.children.push(h);
            // Blocks inherit the enclosing element's injector (directives inside see ancestors).
            const ns = this.ns;
            ops.push(() =>
              this.inNamespace(ns, () => this.block(node, h.variable as string, env, indent, inj)),
            );
            break;
          }
          case 'Comment':
            break;
        }
      }
    };
    build(nodes, root, null, injector);

    // A leading anchor gets an empty text marker from template() at runtime.
    const topLevel = root.children;
    if (topLevel[0]?.kind === 'anchor')
      topLevel.unshift({ kind: 'text', children: [], needed: false, variable: null });

    const lines: string[] = [];
    // Module-level: prefixed with the component name (several components may share a file).
    const tpl = `$$${this.prefix}_tpl${String(++this.counter)}`;
    this.declarations.push(
      `const ${tpl} = ${this.rt('template')}(${js(html)}${viewNs === null ? '' : `, ${js(viewNs)}`});`,
    );
    const rootVar = this.id('root');
    lines.push(`const ${rootVar} = ${tpl}();`);
    if (topLevel.length === 1) {
      const only = topLevel[0] as HNode;
      only.variable = rootVar;
      this.access(only.children, rootVar, lines);
    } else {
      this.access(topLevel, rootVar, lines);
    }
    const body: string[] = [];
    for (const group of [templates, lets, components, ops])
      for (const op of group) body.push(...op());
    this.pipeStack.pop();
    lines.push(...pipeDecls, ...body);
    lines.push(`return ${rootVar};`);
    return lines.map((l) => indent + l.replace(/\n/g, `\n${indent}`)).join('\n');
  }

  /** Emits variables for the children (and descendants) that code needs. */
  private access(children: HNode[], parentVar: string, lines: string[]): void {
    const needs = (h: HNode): boolean => h.needed || h.children.some(needs);
    let last = -1;
    children.forEach((c, i) => {
      if (needs(c)) last = i;
    });
    let prev: string | null = null;
    for (let i = 0; i <= last; i++) {
      const child = children[i] as HNode;
      const variable = this.id('n');
      lines.push(
        `const ${variable} = ${prev === null ? `${parentVar}.firstChild` : `${prev}.nextSibling`};`,
      );
      child.variable = variable;
      prev = variable;
      if (child.children.length > 0) this.access(child.children, variable, lines);
    }
  }

  private checkTextPlacement(text: string, parentElement: Element | null, span: Span): void {
    if (
      parentElement &&
      TABLE_STRUCTURE.has(parentElement.name.toLowerCase()) &&
      text.trim() !== ''
    ) {
      this.error(
        'LIPI-3001',
        `Text can't appear directly inside <${parentElement.name}>; the browser would move it out of the table.`,
        span,
        'Put it inside a <td> or <th>.',
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Elements
  // ---------------------------------------------------------------------------

  private element(
    el: Element,
    parent: HNode,
    parentElement: Element | null,
    env: Env,
    inj: string,
    indent: string,
    ops: (() => string[])[],
    components: (() => string[])[],
    templates: (() => string[])[],
    emit: (html: string) => void,
    build: (
      list: readonly TemplateNode[],
      parent: HNode,
      parentElement: Element | null,
      inj: string,
    ) => void,
  ): void {
    const name = el.name;
    const lower = name.toLowerCase();
    const parentLower = parentElement?.name.toLowerCase() ?? null;
    if (lower === 'tr' && parentLower === 'table') {
      this.error(
        'LIPI-3001',
        '<tr> directly inside <table>: the browser inserts a <tbody>, which would break the template.',
        el.startTagSpan,
        'Wrap the rows in <tbody> (or <thead>/<tfoot>).',
      );
    }
    const allowed = parentLower === null ? undefined : TABLE_CHILDREN[parentLower];
    if (allowed !== undefined && !allowed.has(lower) && !TABLE_NEUTRAL.has(lower)) {
      this.error(
        'LIPI-3001',
        `<${name}> can't be a child of <${parentElement?.name ?? ''}>: the browser would move it out of the table.`,
        el.startTagSpan,
        parentLower === 'tr'
          ? 'Put it inside a <td> or <th>.'
          : 'Use table elements (<tr>, <td>), or an attribute selector on them (<tr app-row>).',
      );
    }
    if ((lower === 'form' && this.insideForm) || (lower === 'button' && this.insideButton)) {
      this.error(
        'LIPI-3002',
        `<${name}> elements can't be nested: the browser would ${lower === 'form' ? 'ignore the inner form' : 'close the outer button'}.`,
        el.startTagSpan,
      );
    }
    if (parentLower === 'p' && BLOCK_IN_P.has(lower)) {
      this.error(
        'LIPI-3002',
        `<${name}> can't be inside <p>: the browser would close the <p> first.`,
        el.startTagSpan,
        'Use a <div> instead of the <p>.',
      );
    }
    if (lower === 'a' && this.insideAnchor) {
      this.error(
        'LIPI-3002',
        "Links (<a>) can't be nested: the browser would close the outer link.",
        el.startTagSpan,
      );
    }

    const analysis = this.options.analysis;
    // <ng-template> and <ng-content> become anchor comments in the static HTML.
    const anchor = name === 'ng-template' || name === 'ng-content';
    const h: HNode = {
      kind: anchor ? 'anchor' : 'element',
      children: [],
      needed: false,
      variable: null,
    };
    parent.children.push(h);
    const v = (): string => h.variable as string;
    const inner = `${indent}  `;

    // <ng-content>: a slot for content projected by the parent.
    if (name === 'ng-content') {
      emit('<!>');
      h.needed = true;
      const slot = analysis.contentSlots.get(el) ?? 0;
      ops.push(() => [`${this.rt('projectContent')}(${v()}, $$c, ${String(slot)});`]);
      return;
    }

    const isTemplate = name === 'ng-template';
    const match = isTemplate ? null : (analysis.components.get(el) ?? null);
    const dirs = analysis.directives.get(el) ?? [];
    if (isTemplate) {
      emit('<!>');
    } else {
      let attrs = '';
      for (const a of el.attributes)
        attrs += a.value === '' ? ` ${a.name}` : ` ${a.name}="${escapeAttr(a.value)}"`;
      if (this.options.scopeAttribute !== null) attrs += ` ${this.options.scopeAttribute}`;
      emit(`<${name}${attrs}>`);
    }

    const tplVar = isTemplate ? this.id('tref') : null;
    const eiVar = dirs.length > 0 ? this.id('ei') : null;
    const dirVars = dirs.map(() => this.id('dir'));
    const cmpVar = match !== null ? this.id('cmp') : null;
    const childInj = eiVar ?? inj;
    if (isTemplate || match !== null || dirs.length > 0 || el.references.length > 0)
      h.needed = true;

    for (const ref of el.references) {
      const dirIndex = ref.value !== '' ? dirs.findIndex((d) => d.meta.exportAs === ref.value) : -1;
      if (dirIndex !== -1) env.names.set(ref, dirVars[dirIndex] as string);
      else if (tplVar !== null) env.names.set(ref, tplVar);
      else if (cmpVar !== null) env.names.set(ref, `${cmpVar}.instance`);
      else env.names.set(ref, `\u0000${String(this.refSlots.push(h) - 1)}`);
    }

    // Who consumes each binding: the component and/or directives declaring it.
    const consumers = match === null ? dirs : [match, ...dirs];
    const domInputs = el.inputs.filter(
      (b) => !(b.type === 'property' && consumers.some((c) => c.meta.inputs.has(b.name))),
    );
    const domOutputs = el.outputs.filter(
      (o) =>
        o.target !== null ||
        o.modifiers.length > 0 ||
        !consumers.some((c) => c.meta.outputs.has(o.name)),
    );
    if (!isTemplate && (domInputs.length > 0 || domOutputs.length > 0)) h.needed = true;

    const bindingsFor = (index: number): string => {
      const meta = (consumers[index] as ScopeComponent).meta;
      const inputs: string[] = [];
      const outputs: string[] = [];
      for (const a of el.attributes)
        if (meta.inputs.has(a.name)) inputs.push(`${js(a.name)}: () => ${js(a.value)}`);
      for (const b of el.inputs) {
        if (b.type === 'property' && meta.inputs.has(b.name))
          inputs.push(`${js(b.name)}: ${this.getter(this.expr(b.value, env))}`);
      }
      for (const t of el.twoWayBindings) {
        if (meta.inputs.has(t.name))
          inputs.push(
            `${js(t.name)}: ${this.getter(`${this.rt('unwrap')}(${this.expr(t.value, env)})`)}`,
          );
        if (meta.outputs.has(`${t.name}Change`))
          outputs.push(`${js(`${t.name}Change`)}: ${this.twoWayHandler(t, env)}`);
      }
      for (const o of el.outputs) {
        if (o.target === null && o.modifiers.length === 0 && meta.outputs.has(o.name)) {
          outputs.push(
            `${js(o.name)}: ($event) => {\n  try {\n    ${this.statements(o.handler, env)}\n  } finally {\n    $$c.markForCheck();\n  }\n}`,
          );
        }
      }
      return `{ inputs: { ${inputs.join(', ')} }, outputs: { ${outputs.join(', ')} } }`;
    };

    const ns = this.ns;
    if (tplVar !== null) {
      templates.push(() => {
        const ctxVar = this.id('tc');
        const body = this.inNamespace(ns, () =>
          this.view(el.children, env, inner, childInj, (tEnv) => {
            for (const a of el.attributes) {
              if (a.name.startsWith('let-'))
                tEnv.names.set(a, `${ctxVar}[${js(a.value === '' ? '$implicit' : a.value)}]`);
            }
          }),
        );
        return [
          `const ${tplVar} = ${this.rt('templateRef')}((${ctxVar}) => {\n${body}\n${indent}});`,
        ];
      });
    }

    components.push(() => {
      const lines: string[] = [];
      if (eiVar !== null) {
        const options = [`directives: [${dirs.map((d) => d.localName).join(', ')}]`];
        if (tplVar !== null) options.push(`templateRef: ${tplVar}`);
        lines.push(
          `const ${eiVar} = ${this.rt('elementInjector')}(${v()}, ${inj}, { ${options.join(', ')} });`,
        );
      }
      if (dirs.length > 0) {
        // All at once, so directives on this element can inject each other.
        const entries = dirs.map((d, i) => {
          const index = match === null ? i : i + 1;
          return `[${d.localName}, ${bindingsFor(index)}]`;
        });
        lines.push(
          `const [${dirVars.join(', ')}] = ${this.rt('directives')}(${eiVar as string}, [${entries.join(', ')}]${match !== null ? ', true' : ''});`,
        );
      }
      if (match !== null) {
        const slots = analysis.projections.get(el);
        const projection = slots
          ? `, [${slots.map((nodes) => (nodes.length === 0 ? 'null' : `() => {\n${this.inNamespace(ns, () => this.view(nodes, env, inner, inj))}\n${indent}}`)).join(', ')}]`
          : '';
        lines.push(
          `const ${cmpVar as string} = ${this.rt('component')}(${v()}, ${match.localName}, ${bindingsFor(0)}, ${childInj}${projection});`,
        );
        if (eiVar !== null)
          lines.push(`${this.rt('hostComponent')}(${eiVar}, ${cmpVar as string});`);
      }
      if (!isTemplate) {
        for (const b of domInputs) lines.push(...this.binding(b, v(), env, lower));
        for (const o of domOutputs) lines.push(...this.listener(o, v(), env));
      }
      return lines;
    });

    const wasInsideAnchor = this.insideAnchor;
    const wasInsideForm = this.insideForm;
    const wasInsideButton = this.insideButton;
    if (lower === 'a') this.insideAnchor = true;
    if (lower === 'form') this.insideForm = true;
    if (lower === 'button') this.insideButton = true;
    if (match === null && !isTemplate) {
      this.ns = childNamespace(lower, ns);
      build(el.children, h, el, childInj);
      this.ns = ns;
    }
    this.insideAnchor = wasInsideAnchor;
    this.insideForm = wasInsideForm;
    this.insideButton = wasInsideButton;
    if (!isTemplate && !VOID.has(lower)) emit(`</${name}>`);
  }

  private insideAnchor = false;
  private insideForm = false;
  private insideButton = false;
  /** Namespace of the content being generated: inside `<svg>` or `<math>`, else null (HTML). */
  private ns: 'svg' | 'math' | null = null;

  private inNamespace<T>(ns: 'svg' | 'math' | null, fn: () => T): T {
    const previous = this.ns;
    this.ns = ns;
    try {
      return fn();
    } finally {
      this.ns = previous;
    }
  }
  /** Element references are resolved lazily because variables are assigned after building. */
  private readonly refSlots: HNode[] = [];
  /** Pipe instance declarations of the views being generated (innermost last). */
  private readonly pipeStack: string[][] = [];

  private binding(b: BoundAttribute, el: string, env: Env, tag: string): string[] {
    const value = this.expr(b.value, env);
    const lower = b.name.toLowerCase();
    switch (b.type) {
      case 'property': {
        if (b.name.includes('-') || b.name.includes(':')) {
          return [
            `${this.rt('bindAttribute')}(${el}, ${js(b.name)}, ${this.getter(this.secure(tag, lower, value))});`,
          ];
        }
        const prop = ATTR_TO_PROPERTY[lower] ?? b.name;
        const safe = this.secure(tag, lower, value);
        if (isConstant(b.value)) return [`${el}[${js(prop)}] = ${safe};`];
        return [`${this.rt('bindProperty')}(${el}, ${js(prop)}, ${this.getter(safe)});`];
      }
      case 'attribute':
        return [
          `${this.rt('bindAttribute')}(${el}, ${js(b.name)}, ${this.getter(this.secure(tag, lower, value))});`,
        ];
      case 'class':
        return [`${this.rt('bindClass')}(${el}, ${js(b.name)}, ${this.getter(value)});`];
      case 'classMap':
        return [`${this.rt('bindClassMap')}(${el}, ${this.getter(value)});`];
      case 'style':
        return [
          `${this.rt('bindStyle')}(${el}, ${js(b.name)}, ${this.getter(value)}${b.unit ? `, ${js(b.unit)}` : ''});`,
        ];
      case 'styleMap':
        return [`${this.rt('bindStyleMap')}(${el}, ${this.getter(value)});`];
    }
  }

  /** Wraps a DOM binding value for its security context (ADR-031). */
  private secure(tag: string, lowerName: string, value: string): string {
    switch (securityContext(tag, lowerName)) {
      case 'html':
        return `${this.rt('sanitizeHtmlBinding')}(${value})`;
      case 'resourceUrl':
        return `${this.rt('sanitizeResourceUrl')}(${value})`;
      case 'srcset':
        return `${this.rt('sanitizeSrcset')}(${value})`;
      case 'url':
        return `${this.rt('sanitizeUrl')}(${value})`;
      default:
        return value;
    }
  }

  private listener(o: BoundEvent, el: string, env: Env): string[] {
    const target = o.target ?? el;
    let guard = '';
    if (o.modifiers.length > 0) {
      if (!KEY_EVENTS.has(o.name)) {
        this.error(
          'LIPI-3003',
          `Event modifiers ('${o.name}.${o.modifiers.join('.')}') are only supported on keyboard events (keydown, keyup).`,
          o.nameSpan,
        );
      }
      guard = `if (!${this.rt('keyMatches')}($event, ${js(o.modifiers)})) return;\n  `;
    }
    return [
      `${this.rt('listen')}(${target}, ${js(o.name)}, ($event) => {\n  ${guard}try {\n    ${this.statements(o.handler, env)}\n  } finally {\n    $$c.markForCheck();\n  }\n});`,
    ];
  }

  private twoWayHandler(t: TwoWayBinding, env: Env): string {
    // Assignable target: no refresh read here (it would not be assignable).
    const target = this.exprRaw(t.value, env);
    return `($event) => {\n  ${this.rt('twoWaySet')}(${target}, ($$value) => { ${target} = $$value; }, $event);\n  $$c.markForCheck();\n}`;
  }

  // ---------------------------------------------------------------------------
  // Blocks
  // ---------------------------------------------------------------------------

  private block(
    node: TemplateNode,
    anchor: string,
    env: Env,
    indent: string,
    inj: string,
  ): string[] {
    const inner = `${indent}  `;
    const fn = (params: string, body: string): string => `(${params}) => {\n${body}\n${indent}}`;
    switch (node.kind) {
      case 'IfBlock': {
        const branches: string[] = [];
        let elseFn = '';
        for (const branch of node.branches) {
          const valueVar = this.id('v');
          const branchEnv = this.childEnv(env, branch, valueVar);
          const render = fn(
            branch.alias ? valueVar : '',
            this.view(branch.children, branchEnv, inner, inj),
          );
          if (branch.condition === null) elseFn = `, ${render}`;
          else
            branches.push(
              `{ when: ${this.getter(this.expr(branch.condition, env))}, render: ${render} }`,
            );
        }
        return [`${this.rt('ifBlock')}(${anchor}, [${branches.join(', ')}]${elseFn});`];
      }
      case 'SwitchBlock': {
        const cases: string[] = [];
        let defaultFn = '';
        for (const c of node.cases) {
          const render = fn('', this.view(c.children, env, inner, inj));
          if (c.expression === null) defaultFn = `, ${render}`;
          else
            cases.push(
              `{ match: ${this.getter(this.expr(c.expression, env))}, render: ${render} }`,
            );
        }
        return [
          `${this.rt('switchBlock')}(${anchor}, ${this.getter(this.expr(node.expression, env))}, [${cases.join(', ')}]${defaultFn});`,
        ];
      }
      case 'ForBlock': {
        const trackEnv: Env = {
          names: new Map(),
          rows: new Map([[node, { item: '$$item', index: '$$index', count: null }]]),
          parent: env,
        };
        // Track keys are computed during reconciliation: not a reactive binding.
        const track = `($$item, $$index) => ${this.exprRaw(node.track, trackEnv)}`;
        const rowVar = this.id('row');
        const rowEnv: Env = {
          names: new Map(),
          rows: new Map([
            [
              node,
              { item: `${rowVar}.item()`, index: `${rowVar}.index()`, count: `${rowVar}.count()` },
            ],
          ]),
          parent: env,
        };
        const render = fn(rowVar, this.view(node.children, rowEnv, inner, inj));
        const empty = node.empty
          ? `, ${fn('', this.view(node.empty.children, env, inner, inj))}`
          : '';
        return [
          `${this.rt('forBlock')}(${anchor}, ${this.getter(this.expr(node.expression, env))}, ${track}, ${render}${empty});`,
        ];
      }
      default:
        return [];
    }
  }

  private childEnv(env: Env, branch: IfBranch, valueVar: string): Env {
    const names = new Map<object, string>();
    if (branch.alias) names.set(branch, `${valueVar}()`);
    return { names, rows: new Map(), parent: env };
  }

  // ---------------------------------------------------------------------------
  // Expressions
  // ---------------------------------------------------------------------------

  /** True while emitting an expression that reads a component member. */
  private readsCtx = false;

  /** Wraps an expression as a binding getter, reading `refresh` if it reads plain fields. */
  private getter(code: string): string {
    return `() => ${code}`;
  }

  private interpolation(
    strings: readonly string[],
    expressions: readonly Expression[],
    env: Env,
  ): string {
    const parts: string[] = [];
    let readsCtx = false;
    for (let i = 0; i < strings.length; i++) {
      const s = strings[i] as string;
      if (s !== '') parts.push(js(s));
      const e = expressions[i];
      if (e !== undefined) {
        const code = this.exprRaw(e, env);
        readsCtx ||= this.readsCtx;
        parts.push(`${this.rt('str')}(${code})`);
      }
    }
    const joined = parts.join(' + ') || '""';
    return readsCtx ? `($$c.refresh(), ${joined})` : joined;
  }

  /** An expression; if it reads component members it also reads `refresh` first. */
  private expr(e: Expression, env: Env): string {
    const code = this.exprRaw(e, env);
    return this.readsCtx ? `($$c.refresh(), ${code})` : code;
  }

  /** Event handler statements (`;`-separated in the template). */
  private statements(e: Expression, env: Env): string {
    const list = e.kind === 'Sequence' ? e.expressions : [e];
    return list.map((s) => `${this.exprRaw(s, env)};`).join('\n    ');
  }

  private lookup(symbol: LocalSymbol, env: Env): string {
    for (let e: Env | null = env; e !== null; e = e.parent) {
      switch (symbol.kind) {
        case 'for-item':
        case 'for-context': {
          const row = e.rows.get(symbol.block);
          if (row === undefined) continue;
          if (symbol.kind === 'for-item') return row.item;
          switch (symbol.variable) {
            case '$index':
              return row.index;
            case '$count':
              return row.count ?? 'undefined';
            case '$first':
              return `(${row.index} === 0)`;
            case '$last':
              return `(${row.index} === ${row.count ?? 'NaN'} - 1)`;
            case '$even':
              return `(${row.index} % 2 === 0)`;
            case '$odd':
              return `(${row.index} % 2 === 1)`;
          }
          continue;
        }
        case 'let': {
          const found = e.names.get(symbol.decl);
          if (found !== undefined) return found;
          continue;
        }
        case 'ref': {
          const found = e.names.get(symbol.decl);
          if (found === undefined) continue;
          if (found.startsWith('\u0000')) {
            const slot = this.refSlots[Number(found.slice(1))] as HNode;
            return slot.variable as string;
          }
          return found;
        }
        case 'template-var': {
          const found = e.names.get(symbol.attr);
          if (found !== undefined) return found;
          continue;
        }
        case 'if-alias': {
          const found = e.names.get(symbol.branch);
          if (found !== undefined) return found;
          continue;
        }
        case 'event':
          return '$event';
        case 'arrow-param':
          return symbol.name;
      }
    }
    return 'undefined';
  }

  /** Emits JavaScript for `e`; sets `readsCtx` if it touches the component. */
  private exprRaw(e: Expression, env: Env): string {
    this.readsCtx = false;
    const out = this.emit(e, env);
    return out;
  }

  private emit(e: Expression, env: Env): string {
    switch (e.kind) {
      case 'Empty':
        return 'undefined';
      case 'Literal':
        // JSON has no Infinity, NaN or -0.
        if (typeof e.value === 'number' && (!Number.isFinite(e.value) || Object.is(e.value, -0)))
          return Object.is(e.value, -0) ? '-0' : String(e.value);
        return js(e.value);
      case 'This':
        this.readsCtx = true;
        return '$$ctx';
      case 'PropertyRead': {
        if (e.receiver === null) {
          const symbol = this.options.analysis.symbols.get(e);
          if (symbol !== undefined) return this.lookup(symbol, env);
          this.readsCtx = true;
          return `$$ctx.${e.name}`;
        }
        const receiver = this.emit(e.receiver, env);
        return `${receiver}${e.optional ? '?.' : '.'}${e.name}`;
      }
      case 'KeyedRead':
        return `${this.emit(e.receiver, env)}${e.optional ? '?.' : ''}[${this.emit(e.key, env)}]`;
      case 'Call':
        return `${this.emit(e.callee, env)}${e.optional ? '?.' : ''}(${e.args.map((a) => this.emit(a, env)).join(', ')})`;
      case 'Unary':
        return `(${e.operator}${e.operator === 'typeof' ? ' ' : ''}${this.emit(e.operand, env)})`;
      case 'Binary':
        return `(${this.emit(e.left, env)} ${e.operator} ${this.emit(e.right, env)})`;
      case 'Conditional':
        return `(${this.emit(e.condition, env)} ? ${this.emit(e.whenTrue, env)} : ${this.emit(e.whenFalse, env)})`;
      case 'NonNull':
        return this.emit(e.expression, env);
      case 'Array':
        return `[${e.elements.map((x) => this.emit(x, env)).join(', ')}]`;
      case 'Object':
        // Parenthesized: as an arrow body, `{` would start a block.
        return `({ ${e.entries.map((x) => `${js(x.key)}: ${this.emit(x.value, env)}`).join(', ')} })`;
      case 'Arrow':
        return `((${e.params.map((p) => p.name).join(', ')}) => ${this.emit(e.body, env)})`;
      case 'Assignment':
        return `(${this.emit(e.target, env)} = ${this.emit(e.value, env)})`;
      case 'Sequence':
        return `(${e.expressions.map((x) => this.emit(x, env)).join(', ')})`;
      case 'Interpolation':
        return e.strings
          .map(
            (s, i) =>
              js(s) +
              (i < e.expressions.length
                ? ` + ${this.rt('str')}(${this.emit(e.expressions[i] as Expression, env)}) + `
                : ''),
          )
          .join('');
      case 'Pipe': {
        const resolved = this.options.analysis.pipes.get(e);
        if (resolved === undefined) return 'undefined'; // reported by analysis
        const decls = this.pipeStack[this.pipeStack.length - 1] as string[];
        const pipeVar = this.id('pipe');
        decls.push(`const ${pipeVar} = ${this.rt('pipe')}(${resolved.localName}, $$c.injector);`);
        return `${pipeVar}(${[e.input, ...e.args].map((x) => this.emit(x, env)).join(', ')})`;
      }
    }
  }
}

/** The namespace of an element's children (`lower`: its lower-case name). */
function childNamespace(lower: string, ns: 'svg' | 'math' | null): 'svg' | 'math' | null {
  if (lower === 'svg') return 'svg';
  if (lower === 'math') return 'math';
  // HTML integration points: their content is HTML again.
  if (ns === 'svg' && (lower === 'foreignobject' || lower === 'desc' || lower === 'title'))
    return null;
  if (ns === 'math' && /^(mi|mo|mn|ms|mtext|annotation-xml)$/.test(lower)) return null;
  return ns;
}

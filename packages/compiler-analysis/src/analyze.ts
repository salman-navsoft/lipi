/**
 * Template analysis: resolves names, matches components and directives,
 * resolves pipes, assigns projected content to `<ng-content>` slots and
 * checks bindings. Produces diagnostics (`LIPI-2xxx`) plus the information
 * code generation needs.
 */
import {
  walkExpression,
  type Arrow,
  type BoundAttribute,
  type Diagnostic,
  type Element,
  type Expression,
  type ForBlock,
  type IfBranch,
  type LetDeclaration,
  type Pipe,
  type PropertyRead,
  type Reference,
  type Span,
  type TemplateNode,
  type TextAttribute,
} from '@lipi-js/compiler-ast';
import {
  matchesSelector,
  parseSelector,
  type CssSelector,
  type ElementDescription,
} from './selector.js';

/** What the compiler knows about a component or directive. */
export interface ComponentMeta {
  /** Defaults to 'component'. */
  readonly kind?: 'component' | 'directive';
  readonly name: string;
  readonly selector: string | null;
  readonly selectors: readonly CssSelector[];
  /** Public input name → class field and whether it is required. */
  readonly inputs: ReadonlyMap<string, { readonly field: string; readonly required: boolean }>;
  /** Public output names, including `<model>Change`. */
  readonly outputs: ReadonlySet<string>;
  /**
   * Public output name → the class field that declares it (for `<model>Change`,
   * the model field). Used to type `$event`; may be absent in older metadata.
   */
  readonly outputFields?: ReadonlyMap<string, string>;
  /** Directives: name for `#ref="name"`. */
  readonly exportAs?: string | null;
  /** Components: `select` of each `<ng-content>` in template order (`null` = default slot). */
  readonly ngContentSelectors?: readonly (string | null)[];
}

export interface PipeMeta {
  readonly name: string;
  readonly pipeName: string;
  readonly pure: boolean;
}

/** A component or directive usable in a template, with the identifier of its class. */
export interface ScopeComponent {
  readonly meta: ComponentMeta;
  readonly localName: string;
}

export interface ScopePipe {
  readonly meta: PipeMeta;
  readonly localName: string;
}

export type LocalSymbol =
  | { readonly kind: 'let'; readonly name: string; readonly decl: LetDeclaration }
  | {
      readonly kind: 'ref';
      readonly name: string;
      readonly decl: Reference;
      readonly element: Element;
      /** Set when the reference names a directive (`#x="exportAs"`). */
      readonly directive: ScopeComponent | null;
    }
  | { readonly kind: 'for-item'; readonly name: string; readonly block: ForBlock }
  | {
      readonly kind: 'for-context';
      readonly name: string;
      readonly block: ForBlock;
      readonly variable: string;
    }
  | { readonly kind: 'if-alias'; readonly name: string; readonly branch: IfBranch }
  | {
      readonly kind: 'template-var';
      readonly name: string;
      readonly attr: TextAttribute;
      readonly template: Element;
    }
  | { readonly kind: 'event'; readonly name: '$event' }
  | { readonly kind: 'arrow-param'; readonly name: string; readonly arrow: Arrow };

export interface TemplateAnalysis {
  readonly diagnostics: Diagnostic[];
  /** The component matched on each component element. */
  readonly components: Map<Element, ScopeComponent>;
  /** Directives matched on each element (in scope order). */
  readonly directives: Map<Element, ScopeComponent[]>;
  /** The pipe class for each pipe usage. */
  readonly pipes: Map<Pipe, ScopePipe>;
  /** For component elements with content: the nodes of each `<ng-content>` slot. */
  readonly projections: Map<Element, TemplateNode[][]>;
  /** Slot index of each `<ng-content>` of the compiled component's own template. */
  readonly contentSlots: Map<Element, number>;
  /**
   * What each identifier (a PropertyRead without receiver) refers to.
   * Identifiers not in this map are members of the component instance.
   */
  readonly symbols: Map<PropertyRead, LocalSymbol>;
}

export interface AnalyzeOptions {
  /** Components and directives usable in the template, including the owner itself. */
  readonly components: readonly ScopeComponent[];
  readonly pipes?: readonly ScopePipe[];
  /** Name of the component being compiled, for messages. */
  readonly componentName: string;
}

const FOR_CONTEXT = ['$index', '$first', '$last', '$even', '$odd', '$count'];

/** How a DOM binding's value is checked (ADR-031). */
export type BindingSecurity = 'html' | 'url' | 'srcset' | 'resourceUrl' | 'none';

/** URLs that load code or documents: only explicitly trusted values are allowed. */
const RESOURCE_URLS: Readonly<Record<string, readonly string[]>> = {
  iframe: ['src'],
  frame: ['src'],
  embed: ['src'],
  object: ['data', 'codebase'],
  script: ['src'],
  base: ['href'],
  link: ['href'],
};

/** The security context of binding `name` (lower case) on element `tag` (lower case). */
export function securityContext(tag: string, name: string): BindingSecurity {
  if (name === 'innerhtml' || name === 'srcdoc') return 'html';
  if (RESOURCE_URLS[tag]?.includes(name) === true) return 'resourceUrl';
  if (name === 'srcset') return 'srcset';
  return URL_PROPERTIES.has(name) ? 'url' : 'none';
}

/** URL-valued properties/attributes whose values are checked by `sanitizeUrl`. */
export const URL_PROPERTIES: ReadonlySet<string> = new Set([
  'href',
  'src',
  'action',
  'formaction',
  'poster',
  'cite',
  'background',
  'codebase',
  'data',
  'xlink:href',
  'srcset',
]);

/** `<ng-content>` elements of a template, in order, with their `select` (null = default). */
export function collectContentSlots(
  nodes: readonly TemplateNode[],
): { element: Element; select: string | null }[] {
  const out: { element: Element; select: string | null }[] = [];
  const visit = (list: readonly TemplateNode[]): void => {
    for (const n of list) {
      if (n.kind === 'Element') {
        if (n.name === 'ng-content') {
          const select = n.attributes.find((a) => a.name === 'select')?.value.trim() ?? '';
          out.push({ element: n, select: select === '' || select === '*' ? null : select });
        }
        visit(n.children);
      } else if (n.kind === 'IfBlock')
        n.branches.forEach((b) => {
          visit(b.children);
        });
      else if (n.kind === 'ForBlock') {
        visit(n.children);
        if (n.empty) visit(n.empty.children);
      } else if (n.kind === 'SwitchBlock')
        n.cases.forEach((c) => {
          visit(c.children);
        });
    }
  };
  visit(nodes);
  return out;
}

class Scope {
  private readonly names = new Map<string, LocalSymbol>();
  readonly parent: Scope | null;

  constructor(parent: Scope | null) {
    this.parent = parent;
  }

  declare(symbol: LocalSymbol): boolean {
    if (this.names.has(symbol.name)) return false;
    this.names.set(symbol.name, symbol);
    return true;
  }

  lookup(name: string): LocalSymbol | undefined {
    return this.names.get(name) ?? this.parent?.lookup(name);
  }
}

const EVENT: LocalSymbol = { kind: 'event', name: '$event' };

function describeElement(el: Element): ElementDescription {
  const attributes: Record<string, string> = {};
  for (const a of el.attributes) attributes[a.name.toLowerCase()] = a.value;
  for (const b of el.inputs) if (b.type === 'property') attributes[b.name.toLowerCase()] ??= '';
  for (const b of el.outputs) attributes[b.name.toLowerCase()] ??= '';
  for (const b of el.twoWayBindings) attributes[b.name.toLowerCase()] ??= '';
  const classes = (attributes['class'] ?? '').split(/\s+/).filter(Boolean);
  return { tagName: el.name, attributes, classes };
}

export function analyzeTemplate(
  nodes: readonly TemplateNode[],
  options: AnalyzeOptions,
): TemplateAnalysis {
  const diagnostics: Diagnostic[] = [];
  const components = new Map<Element, ScopeComponent>();
  const directives = new Map<Element, ScopeComponent[]>();
  const pipes = new Map<Pipe, ScopePipe>();
  const projections = new Map<Element, TemplateNode[][]>();
  const contentSlots = new Map<Element, number>();
  const symbols = new Map<PropertyRead, LocalSymbol>();
  const pipeByName = new Map((options.pipes ?? []).map((p) => [p.meta.pipeName, p] as const));

  collectContentSlots(nodes).forEach((slot, i) => contentSlots.set(slot.element, i));

  const error = (code: string, message: string, span: Span, hint?: string): void => {
    diagnostics.push(
      hint === undefined
        ? { code, message, severity: 'error', span }
        : { code, message, severity: 'error', span, hint },
    );
  };

  // ---------------------------------------------------------------------------
  // Expressions
  // ---------------------------------------------------------------------------

  const visitExpression = (expr: Expression, scope: Scope, mode: 'binding' | 'action'): void => {
    const visit = (e: Expression, s: Scope): void => {
      walkExpression(e, (node) => {
        switch (node.kind) {
          case 'Arrow': {
            const inner = new Scope(s);
            for (const p of node.params)
              inner.declare({ kind: 'arrow-param', name: p.name, arrow: node });
            visit(node.body, inner);
            return false;
          }
          case 'PropertyRead':
            if (node.receiver === null) {
              const symbol =
                s.lookup(node.name) ??
                (mode === 'action' && node.name === '$event' ? EVENT : undefined);
              if (symbol) symbols.set(node, symbol);
            }
            return;
          case 'Pipe': {
            const resolved = pipeByName.get(node.name);
            if (resolved) pipes.set(node, resolved);
            else {
              const known = [...pipeByName.keys()];
              error(
                'LIPI-2010',
                `Unknown pipe '${node.name}'.`,
                node.nameSpan,
                `Add the pipe class to the 'imports' of ${options.componentName}${known.length ? ` (pipes in scope: ${known.join(', ')})` : ''}.`,
              );
            }
            return;
          }
          case 'Assignment': {
            const target = node.target;
            if (target.kind === 'PropertyRead' && target.receiver === null) {
              const symbol = s.lookup(target.name);
              if (symbol !== undefined && symbol.kind !== 'arrow-param') {
                error(
                  'LIPI-2013',
                  `Cannot assign to template variable '${target.name}'.`,
                  target.span,
                  'Assign to a component property or signal instead.',
                );
              }
            }
            return;
          }
          default:
            return;
        }
      });
    };
    visit(expr, scope);
  };

  // ---------------------------------------------------------------------------
  // Elements
  // ---------------------------------------------------------------------------

  const checkSecurity = (b: BoundAttribute): void => {
    const lower = b.name.toLowerCase();
    if ((b.type === 'property' || b.type === 'attribute') && lower.startsWith('on')) {
      error(
        'LIPI-2008',
        `Binding to event handler ${b.type} '${b.name}' is not allowed.`,
        b.nameSpan,
        `Use an event binding instead, e.g. (${lower.slice(2)})="…".`,
      );
    } else if (b.type === 'property' && lower === 'outerhtml') {
      error(
        'LIPI-2009',
        `Binding to 'outerHTML' is not supported: it would replace the element itself.`,
        b.nameSpan,
        'Bind [innerHTML] on a wrapper element instead (it is sanitized).',
      );
    } else if (b.type === 'attribute' && (lower === 'srcdoc' || lower === 'innerhtml')) {
      error(
        'LIPI-2009',
        `Binding the '${b.name}' attribute is not supported.`,
        b.nameSpan,
        `Use the property binding [${lower === 'srcdoc' ? 'srcdoc' : 'innerHTML'}] (it is sanitized).`,
      );
    }
  };

  const hasInput = (list: readonly ScopeComponent[], name: string): boolean =>
    list.some((d) => d.meta.inputs.has(name));
  const hasOutput = (list: readonly ScopeComponent[], name: string): boolean =>
    list.some((d) => d.meta.outputs.has(name));

  const visitElement = (el: Element, scope: Scope): void => {
    if (el.name === 'ng-container') {
      error(
        'LIPI-2017',
        '<ng-container> with attributes or bindings is not supported.',
        el.startTagSpan,
        'Use a structural directive on it (*ngTemplateOutlet="…", *ngIf="…") or an <ng-template>.',
      );
      return;
    }
    if (el.name === 'ng-content') {
      const other = el.attributes.filter((a) => a.name !== 'select');
      if (
        other.length > 0 ||
        el.inputs.length > 0 ||
        el.outputs.length > 0 ||
        el.references.length > 0
      ) {
        error(
          'LIPI-2018',
          "<ng-content> only supports a static 'select' attribute.",
          el.startTagSpan,
        );
      }
      if (el.children.some((c) => !(c.kind === 'Text' && c.value.trim() === ''))) {
        error('LIPI-2018', '<ng-content> fallback content is not supported.', el.startTagSpan);
      }
      return;
    }

    const description = describeElement(el);
    const matching = options.components.filter(
      (c) => c.meta.selectors.length > 0 && matchesSelector(c.meta.selectors, description),
    );
    const comps = matching.filter((c) => (c.meta.kind ?? 'component') === 'component');
    const dirs = matching.filter((c) => c.meta.kind === 'directive');
    const isTemplate = el.name === 'ng-template';
    if (comps.length > 1) {
      error(
        'LIPI-2002',
        `Several components match <${el.name}>: ${comps.map((m) => m.meta.name).join(', ')}.`,
        el.startTagSpan,
        'Make the selectors more specific.',
      );
    }
    const match = isTemplate ? null : (comps[0] ?? null);
    // An element is also known when a directive selects it by name (e.g. <router-outlet>).
    const tag = el.name.toLowerCase();
    const namedByDirective = dirs.some((d) => d.meta.selectors.some((sel) => sel.element === tag));
    if (
      match === null &&
      !namedByDirective &&
      !isTemplate &&
      el.name.includes('-') &&
      !el.name.includes(':')
    ) {
      error(
        'LIPI-2001',
        `'${el.name}' is not a known element.`,
        el.nameSpan,
        `If '${el.name}' is a LIPI component, add it to the 'imports' of ${options.componentName}. (Custom-element schemas are not supported yet.)`,
      );
    }
    if (match !== null) components.set(el, match);
    if (dirs.length > 0) directives.set(el, dirs);
    const consumers = match === null ? dirs : [match, ...dirs];

    for (const b of el.inputs) {
      checkSecurity(b);
      const consumed = b.type === 'property' && hasInput(consumers, b.name);
      if (!consumed && b.type === 'property' && (match !== null || isTemplate)) {
        error(
          'LIPI-2003',
          isTemplate
            ? `'${b.name}' is not an input of any directive on this <ng-template>.`
            : `'${b.name}' is not an input of ${(match as ScopeComponent).meta.name}${dirs.length ? ' or its directives' : ''}.`,
          b.nameSpan,
          isTemplate
            ? `Import the directive that provides '${b.name}' (e.g. NgIf/NgFor from @lipi-js/common).`
            : inputHint((match as ScopeComponent).meta),
        );
      }
      visitExpression(b.value, scope, 'binding');
    }
    for (const t of el.twoWayBindings) {
      if (consumers.length === 0) {
        error(
          'LIPI-2007',
          `Two-way binding '[(${t.name})]' on <${el.name}> needs a directive that provides an input '${t.name}' and an output '${t.name}Change', and none matches this element.`,
          t.nameSpan,
          t.name === 'ngModel'
            ? `Add FormsModule (or NgModel) from @lipi-js/forms to the 'imports' of ${options.componentName}.`
            : `Import such a directive, or use [${t.name}]="…" with an (input) or (change) event.`,
        );
      } else if (!hasInput(consumers, t.name) || !hasOutput(consumers, `${t.name}Change`)) {
        error(
          'LIPI-2004',
          `[(${t.name})] needs an input '${t.name}' and an output '${t.name}Change'.`,
          t.nameSpan,
          'Declare it with model() in the component or directive.',
        );
      }
      visitExpression(t.value, scope, 'binding');
    }
    for (const o of el.outputs) {
      const eventScope = new Scope(scope);
      eventScope.declare(EVENT);
      visitExpression(o.handler, eventScope, 'action');
    }

    // Required inputs of the component and directives.
    const bound = new Set<string>([
      ...el.inputs.filter((b) => b.type === 'property').map((b) => b.name),
      ...el.twoWayBindings.map((t) => t.name),
      ...el.attributes.map((a) => a.name),
    ]);
    for (const c of consumers) {
      const missing = [...c.meta.inputs]
        .filter(([name, info]) => info.required && !bound.has(name))
        .map(([name]) => name);
      if (missing.length > 0) {
        error(
          'LIPI-2005',
          `<${el.name}> is missing required input${missing.length > 1 ? 's' : ''} ${missing.map((m) => `'${m}'`).join(', ')} of ${c.meta.name}.`,
          el.startTagSpan,
        );
      }
    }

    if (match !== null) {
      assignProjection(el, match);
      for (const slot of projections.get(el) ?? []) visitNodes(slot, scope);
      return;
    }
    if (isTemplate) {
      visitView(el.children, scope, (s) => {
        for (const a of el.attributes) {
          if (!a.name.startsWith('let-')) continue;
          const name = a.name.slice(4);
          if (!s.declare({ kind: 'template-var', name, attr: a, template: el })) {
            error('LIPI-2014', `'${name}' is already declared in this template scope.`, a.nameSpan);
          }
        }
      });
      return;
    }
    visitNodes(el.children, scope);
  };

  /** Distributes a component element's content over its `<ng-content>` slots. */
  const assignProjection = (el: Element, match: ScopeComponent): void => {
    const content = el.children.filter(
      (c) => !(c.kind === 'Comment' || (c.kind === 'Text' && c.value.trim() === '')),
    );
    if (content.length === 0) return;
    const slots = match.meta.ngContentSelectors ?? [];
    if (slots.length === 0) {
      error(
        'LIPI-2006',
        `${match.meta.name} has no <ng-content>, so the content inside <${el.name}> would not be shown.`,
        (content[0] as TemplateNode).span,
        'Add <ng-content /> to its template, or pass data through inputs.',
      );
      return;
    }
    const parsed = slots.map((s) => (s === null ? null : safeParse(s)));
    const fallback = slots.indexOf(null);
    const groups: TemplateNode[][] = slots.map(() => []);
    for (const node of el.children) {
      let target = fallback;
      if (node.kind === 'Element') {
        const description = describeElement(node);
        const found = parsed.findIndex((p) => p !== null && matchesSelector(p, description));
        if (found !== -1) target = found;
      }
      if (target === -1) {
        if (!(node.kind === 'Comment' || (node.kind === 'Text' && node.value.trim() === ''))) {
          error(
            'LIPI-2006',
            `This content matches no <ng-content select> of ${match.meta.name} and it has no default <ng-content>.`,
            node.span,
          );
        }
        continue;
      }
      (groups[target] as TemplateNode[]).push(node);
    }
    projections.set(el, groups);
  };

  // ---------------------------------------------------------------------------
  // Views and blocks
  // ---------------------------------------------------------------------------

  /** Declares the #refs of a view (visible throughout it; not inside nested templates). */
  const declareRefs = (list: readonly TemplateNode[], scope: Scope): void => {
    for (const node of list) {
      if (node.kind !== 'Element') continue;
      const matched = options.components.filter(
        (c) =>
          c.meta.kind === 'directive' &&
          c.meta.selectors.length > 0 &&
          matchesSelector(c.meta.selectors, describeElement(node)),
      );
      for (const r of node.references) {
        let directive: ScopeComponent | null = null;
        if (r.value !== '') {
          directive = matched.find((d) => d.meta.exportAs === r.value) ?? null;
          if (directive === null) {
            error(
              'LIPI-2012',
              `No directive with exportAs '${r.value}' on this element (for '#${r.name}').`,
              r.span,
            );
          }
        }
        if (!scope.declare({ kind: 'ref', name: r.name, decl: r, element: node, directive })) {
          error('LIPI-2014', `'${r.name}' is already declared in this template scope.`, r.nameSpan);
        }
      }
      // Elements share their view's scope; <ng-template> and component content do not add views here.
      if (node.name !== 'ng-template') declareRefs(node.children, scope);
    }
  };

  const visitView = (
    list: readonly TemplateNode[],
    parent: Scope,
    prepare?: (scope: Scope) => void,
  ): void => {
    const scope = new Scope(parent);
    prepare?.(scope);
    declareRefs(list, scope);
    visitNodes(list, scope);
  };

  const visitNodes = (list: readonly TemplateNode[], scope: Scope): void => {
    for (const node of list) {
      switch (node.kind) {
        case 'Element':
          visitElement(node, scope);
          break;
        case 'BoundText':
          visitExpression(node.value, scope, 'binding');
          break;
        case 'LetDeclaration':
          visitExpression(node.value, scope, 'binding');
          if (!scope.declare({ kind: 'let', name: node.name, decl: node })) {
            error(
              'LIPI-2014',
              `'${node.name}' is already declared in this template scope.`,
              node.nameSpan,
            );
          }
          break;
        case 'IfBlock':
          for (const branch of node.branches) {
            if (branch.condition) visitExpression(branch.condition, scope, 'binding');
            visitView(branch.children, scope, (s) => {
              if (branch.alias) s.declare({ kind: 'if-alias', name: branch.alias.name, branch });
            });
          }
          break;
        case 'ForBlock': {
          visitExpression(node.expression, scope, 'binding');
          const trackScope = new Scope(scope);
          trackScope.declare({ kind: 'for-item', name: node.item.name, block: node });
          trackScope.declare({
            kind: 'for-context',
            name: '$index',
            block: node,
            variable: '$index',
          });
          visitExpression(node.track, trackScope, 'binding');
          visitView(node.children, scope, (s) => {
            s.declare({ kind: 'for-item', name: node.item.name, block: node });
            for (const v of FOR_CONTEXT)
              s.declare({ kind: 'for-context', name: v, block: node, variable: v });
            for (const v of node.contextVariables)
              s.declare({ kind: 'for-context', name: v.name, block: node, variable: v.value });
          });
          if (node.empty) visitView(node.empty.children, scope);
          break;
        }
        case 'SwitchBlock':
          visitExpression(node.expression, scope, 'binding');
          for (const c of node.cases) {
            if (c.expression) visitExpression(c.expression, scope, 'binding');
            visitView(c.children, scope);
          }
          break;
        case 'Text':
        case 'Comment':
          break;
      }
    }
  };

  visitView(nodes, new Scope(null));
  return { diagnostics, components, directives, pipes, projections, contentSlots, symbols };
}

function safeParse(selector: string): CssSelector[] | null {
  try {
    return parseSelector(selector);
  } catch {
    return null;
  }
}

function inputHint(meta: ComponentMeta): string {
  const names = [...meta.inputs.keys()];
  return names.length > 0
    ? `Inputs of ${meta.name}: ${names.join(', ')}.`
    : `${meta.name} declares no inputs.`;
}

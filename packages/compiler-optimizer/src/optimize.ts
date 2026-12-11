/**
 * Template AST → AST passes that run before code generation. Every pass is
 * pure (returns new nodes) and independently testable.
 */
import type {
  BoundText,
  Element,
  Expression,
  ForBlock,
  IfBlock,
  Interpolation,
  SwitchBlock,
  TemplateNode,
  Text,
  TextAttribute,
} from '@lipi-js/compiler-ast';

/** Elements whose text content is kept exactly as written. */
const PRESERVE_WHITESPACE = new Set(['pre', 'textarea', 'style', 'script']);
const WS = /[ \t\n\r\f]+/g;
const WS_ONLY = /^[ \t\n\r\f]*$/;

export interface OptimizeOptions {
  /** Keep whitespace exactly as written everywhere. Default: false. */
  readonly preserveWhitespace?: boolean;
}

export function optimizeTemplate(
  nodes: readonly TemplateNode[],
  options: OptimizeOptions = {},
): TemplateNode[] {
  let result = flattenContainers(removeComments(nodes));
  if (options.preserveWhitespace !== true) result = collapseWhitespace(result);
  result = mergeAdjacentText(result);
  return foldConstants(result);
}

// ---------------------------------------------------------------------------
// Tree mapping helper
// ---------------------------------------------------------------------------

/** Applies `fn` to every child list in the tree (element children and block bodies). */
function mapChildren(
  nodes: readonly TemplateNode[],
  fn: (children: readonly TemplateNode[], parent: Element | null) => TemplateNode[],
  parent: Element | null = null,
): TemplateNode[] {
  return fn(nodes, parent).map((node): TemplateNode => {
    switch (node.kind) {
      case 'Element':
        return { ...node, children: mapChildren(node.children, fn, node) };
      case 'IfBlock':
        return {
          ...node,
          branches: node.branches.map((b) => ({
            ...b,
            children: mapChildren(b.children, fn, parent),
          })),
        } satisfies IfBlock;
      case 'ForBlock':
        return {
          ...node,
          children: mapChildren(node.children, fn, parent),
          empty: node.empty
            ? { ...node.empty, children: mapChildren(node.empty.children, fn, parent) }
            : null,
        } satisfies ForBlock;
      case 'SwitchBlock':
        return {
          ...node,
          cases: node.cases.map((c) => ({ ...c, children: mapChildren(c.children, fn, parent) })),
        } satisfies SwitchBlock;
      default:
        return node;
    }
  });
}

// ---------------------------------------------------------------------------
// Passes
// ---------------------------------------------------------------------------

/**
 * A plain `<ng-container>` (no attributes, bindings or references) renders no
 * element: its children take its place. Ones with bindings are left for
 * analysis to report.
 */
export function flattenContainers(nodes: readonly TemplateNode[]): TemplateNode[] {
  return mapChildren(nodes, (children) =>
    children.flatMap((n) => {
      if (n.kind !== 'Element' || n.name !== 'ng-container') return [n];
      const plain =
        n.attributes.length === 0 &&
        n.inputs.length === 0 &&
        n.outputs.length === 0 &&
        n.twoWayBindings.length === 0 &&
        n.references.length === 0;
      return plain ? flattenContainers(n.children) : [n];
    }),
  );
}

/** Comments are not rendered. */
export function removeComments(nodes: readonly TemplateNode[]): TemplateNode[] {
  return mapChildren(nodes, (children) => children.filter((n) => n.kind !== 'Comment'));
}

function insidePreserved(parent: Element | null): boolean {
  return parent !== null && PRESERVE_WHITESPACE.has(parent.name.toLowerCase());
}

/**
 * - Whitespace-only text containing a line break is removed (indentation
 *   between tags); other whitespace-only text becomes a single space.
 * - In other text, runs of whitespace collapse to one space.
 * - Text inside <pre>, <textarea>, <style> is untouched.
 */
export function collapseWhitespace(nodes: readonly TemplateNode[]): TemplateNode[] {
  const transform = (children: readonly TemplateNode[], parent: Element | null): TemplateNode[] => {
    if (insidePreserved(parent)) return [...children];
    const out: TemplateNode[] = [];
    for (const node of children) {
      if (node.kind === 'Text') {
        if (WS_ONLY.test(node.value)) {
          if (!/[\n\r]/.test(node.value)) out.push({ ...node, value: ' ' });
          continue;
        }
        out.push({ ...node, value: node.value.replace(WS, ' ') });
      } else if (node.kind === 'BoundText') {
        out.push({
          ...node,
          value: { ...node.value, strings: node.value.strings.map((s) => s.replace(WS, ' ')) },
        });
      } else {
        out.push(node);
      }
    }
    return out;
  };
  // Preserved elements keep their subtree untouched.
  const walk = (list: readonly TemplateNode[], parent: Element | null): TemplateNode[] =>
    transform(list, parent).map((node): TemplateNode => {
      if (node.kind === 'Element') {
        return insidePreserved(node) ? node : { ...node, children: walk(node.children, node) };
      }
      if (node.kind === 'IfBlock')
        return {
          ...node,
          branches: node.branches.map((b) => ({ ...b, children: walk(b.children, parent) })),
        };
      if (node.kind === 'ForBlock') {
        return {
          ...node,
          children: walk(node.children, parent),
          empty: node.empty ? { ...node.empty, children: walk(node.empty.children, parent) } : null,
        };
      }
      if (node.kind === 'SwitchBlock')
        return {
          ...node,
          cases: node.cases.map((c) => ({ ...c, children: walk(c.children, parent) })),
        };
      return node;
    });
  return walk(nodes, null);
}

function asInterpolation(node: Text | BoundText): Interpolation {
  return node.kind === 'BoundText'
    ? node.value
    : { kind: 'Interpolation', strings: [node.value], expressions: [], span: node.span };
}

/**
 * Adjacent text nodes (e.g. after a comment was removed) become one node, so
 * the static HTML has exactly one text node per template text node.
 */
export function mergeAdjacentText(nodes: readonly TemplateNode[]): TemplateNode[] {
  return mapChildren(nodes, (children) => {
    const out: TemplateNode[] = [];
    for (const node of children) {
      const prev = out[out.length - 1];
      if (
        (node.kind === 'Text' || node.kind === 'BoundText') &&
        (prev?.kind === 'Text' || prev?.kind === 'BoundText')
      ) {
        const a = asInterpolation(prev);
        const b = asInterpolation(node);
        const strings = [
          ...a.strings.slice(0, -1),
          (a.strings[a.strings.length - 1] ?? '') + (b.strings[0] ?? ''),
          ...b.strings.slice(1),
        ];
        const expressions = [...a.expressions, ...b.expressions];
        const merged = { start: prev.span.start, end: node.span.end };
        out[out.length - 1] =
          expressions.length === 0
            ? ({ kind: 'Text', value: strings.join(''), span: merged } satisfies Text)
            : ({
                kind: 'BoundText',
                value: { kind: 'Interpolation', strings, expressions, span: merged },
                span: merged,
              } satisfies BoundText);
      } else {
        out.push(node);
      }
    }
    return out;
  });
}

/**
 * One child list with the text on both sides of `@let` declarations merged:
 * `@let` renders nothing, so the browser parses that text as one node. The
 * declarations move after the merged text. Used by code generation, after
 * analysis (which resolves names in source order); elements and expressions
 * are kept as they are, so analysis results still apply to them.
 */
export function mergeTextAcrossLets(children: readonly TemplateNode[]): TemplateNode[] {
  if (!children.some((n) => n.kind === 'LetDeclaration')) return [...children];
  const out: TemplateNode[] = [];
  let held: TemplateNode[] = [];
  const flush = (): void => {
    out.push(...held);
    held = [];
  };
  for (const node of children) {
    const prev = out[out.length - 1];
    const prevIsText = prev?.kind === 'Text' || prev?.kind === 'BoundText';
    if (node.kind === 'LetDeclaration' && prevIsText) {
      held.push(node);
    } else if (
      (node.kind === 'Text' || node.kind === 'BoundText') &&
      prevIsText &&
      held.length > 0
    ) {
      out[out.length - 1] = mergeTexts(prev, node);
    } else {
      flush();
      out.push(node);
    }
  }
  flush();
  return out;
}

function mergeTexts(prev: Text | BoundText, node: Text | BoundText): Text | BoundText {
  const a = asInterpolation(prev);
  const b = asInterpolation(node);
  const strings = [
    ...a.strings.slice(0, -1),
    (a.strings[a.strings.length - 1] ?? '') + (b.strings[0] ?? ''),
    ...b.strings.slice(1),
  ];
  const expressions = [...a.expressions, ...b.expressions];
  const span = { start: prev.span.start, end: node.span.end };
  return expressions.length === 0
    ? { kind: 'Text', value: strings.join(''), span }
    : { kind: 'BoundText', value: { kind: 'Interpolation', strings, expressions, span }, span };
}

// ---------------------------------------------------------------------------
// Constant folding
// ---------------------------------------------------------------------------

type Primitive = string | number | boolean | null | undefined;
const NOT_CONSTANT = Symbol('not constant');

/** Evaluates expressions made only of literals and operators; otherwise NOT_CONSTANT. */
export function constantValue(expr: Expression): Primitive | typeof NOT_CONSTANT {
  switch (expr.kind) {
    case 'Literal':
      return expr.value;
    case 'Unary': {
      const v = constantValue(expr.operand);
      if (v === NOT_CONSTANT) return v;
      switch (expr.operator) {
        case '!':
          return !v;
        case '-':
          return -(v as number);
        case '+':
          return Number(v);
        case 'typeof':
          return typeof v;
      }
      return NOT_CONSTANT;
    }
    case 'Binary': {
      const l = constantValue(expr.left);
      if (l === NOT_CONSTANT) return l;
      // Short-circuit operators may fold even if the right side is not constant.
      if (expr.operator === '&&' && !l) return l;
      if (expr.operator === '||' && l) return l;
      if (expr.operator === '??' && l !== null && l !== undefined) return l;
      const r = constantValue(expr.right);
      if (r === NOT_CONSTANT) return r;
      const a = l as never;
      const b = r as never;
      switch (expr.operator) {
        case '+':
          return (a as number) + (b as number);
        case '-':
          return a - b;
        case '*':
          return a * b;
        case '/':
          return a / b;
        case '%':
          return a % b;
        case '**':
          return (a as number) ** (b as number);
        case '==':
          return l == r;
        case '!=':
          return l != r;
        case '===':
          return l === r;
        case '!==':
          return l !== r;
        case '<':
          return a < b;
        case '>':
          return a > b;
        case '<=':
          return a <= b;
        case '>=':
          return a >= b;
        case '&&':
        case '||':
        case '??':
          return r;
      }
      return NOT_CONSTANT;
    }
    case 'Conditional': {
      const c = constantValue(expr.condition);
      if (c === NOT_CONSTANT) return c;
      return constantValue(c ? expr.whenTrue : expr.whenFalse);
    }
    default:
      return NOT_CONSTANT;
  }
}

export function isConstant(expr: Expression): boolean {
  return constantValue(expr) !== NOT_CONSTANT;
}

function interpolationText(strings: readonly string[], values: readonly Primitive[]): string {
  let out = strings[0] ?? '';
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    out += (v === null || v === undefined ? '' : String(v)) + (strings[i + 1] ?? '');
  }
  return out;
}

/**
 * - Text interpolations with only constant expressions become static text.
 * - Constant `[attr.x]` bindings become static attributes (or disappear
 *   when null/undefined).
 * Other constant bindings are kept; code generation sets them once without
 * creating an effect.
 */
export function foldConstants(nodes: readonly TemplateNode[]): TemplateNode[] {
  const folded = mapChildren(nodes, (children) =>
    children.map((node): TemplateNode => {
      if (node.kind !== 'BoundText') return node;
      const values = node.value.expressions.map(constantValue);
      if (values.some((v) => v === NOT_CONSTANT)) return node;
      return {
        kind: 'Text',
        value: interpolationText(node.value.strings, values as Primitive[]),
        span: node.span,
      };
    }),
  );
  // Adjacent text may need merging again after folding.
  const merged = mergeAdjacentText(folded);
  const foldAttributes = (list: readonly TemplateNode[]): TemplateNode[] =>
    list.map((node): TemplateNode => {
      if (node.kind === 'Element') {
        const attributes: TextAttribute[] = [...node.attributes];
        const inputs = node.inputs.filter((b) => {
          if (b.type !== 'attribute') return true;
          const v = constantValue(b.value);
          if (v === NOT_CONSTANT) return true;
          if (v !== null && v !== undefined) {
            attributes.push({
              kind: 'TextAttribute',
              name: b.name,
              value: String(v),
              span: b.span,
              nameSpan: b.nameSpan,
              valueSpan: b.valueSpan,
            });
          }
          return false;
        });
        return { ...node, attributes, inputs, children: foldAttributes(node.children) };
      }
      if (node.kind === 'IfBlock')
        return {
          ...node,
          branches: node.branches.map((b) => ({ ...b, children: foldAttributes(b.children) })),
        };
      if (node.kind === 'ForBlock') {
        return {
          ...node,
          children: foldAttributes(node.children),
          empty: node.empty
            ? { ...node.empty, children: foldAttributes(node.empty.children) }
            : null,
        };
      }
      if (node.kind === 'SwitchBlock')
        return {
          ...node,
          cases: node.cases.map((c) => ({ ...c, children: foldAttributes(c.children) })),
        };
      return node;
    });
  return foldAttributes(merged);
}

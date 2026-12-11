/**
 * Generic traversal. `walk*` functions call `visit(node)` in pre-order; if
 * `visit` returns exactly `false`, the node's children are skipped.
 */
import type { Expression } from './expression.js';
import type { AnyTemplateNode, TemplateNode } from './template.js';

/** Direct child expressions of an expression. */
export function expressionChildren(expr: Expression): Expression[] {
  switch (expr.kind) {
    case 'Empty':
    case 'Literal':
    case 'This':
      return [];
    case 'Array':
      return [...expr.elements];
    case 'Object':
      return expr.entries.map((e) => e.value);
    case 'PropertyRead':
      return expr.receiver ? [expr.receiver] : [];
    case 'KeyedRead':
      return [expr.receiver, expr.key];
    case 'Call':
      return [expr.callee, ...expr.args];
    case 'Unary':
      return [expr.operand];
    case 'Binary':
      return [expr.left, expr.right];
    case 'Conditional':
      return [expr.condition, expr.whenTrue, expr.whenFalse];
    case 'NonNull':
      return [expr.expression];
    case 'Pipe':
      return [expr.input, ...expr.args];
    case 'Arrow':
      return [expr.body];
    case 'Assignment':
      return [expr.target, expr.value];
    case 'Sequence':
      return [...expr.expressions];
    case 'Interpolation':
      return [...expr.expressions];
  }
}

/**
 * Visits an expression and its sub-expressions depth-first, parents before children.
 * If `visit` returns `false`, the children of that node are skipped.
 */
export function walkExpression(expr: Expression, visit: (node: Expression) => unknown): void {
  if (visit(expr) === false) return;
  for (const child of expressionChildren(expr)) walkExpression(child, visit);
}

/** Direct child template nodes (attributes, branches and children). */
export function templateChildren(node: AnyTemplateNode): AnyTemplateNode[] {
  switch (node.kind) {
    case 'Element':
      return [
        ...node.attributes,
        ...node.inputs,
        ...node.outputs,
        ...node.twoWayBindings,
        ...node.references,
        ...node.structural,
        ...node.children,
      ];
    case 'IfBlock':
      return [...node.branches];
    case 'ForBlock':
      return node.empty ? [...node.children, node.empty] : [...node.children];
    case 'SwitchBlock':
      return [...node.cases];
    case 'IfBranch':
    case 'ForEmpty':
    case 'SwitchCase':
      return [...node.children];
    default:
      return [];
  }
}

/** Expressions held directly by a template node. */
export function templateExpressions(node: AnyTemplateNode): Expression[] {
  switch (node.kind) {
    case 'BoundText':
      return [node.value];
    case 'BoundAttribute':
    case 'TwoWayBinding':
      return [node.value];
    case 'BoundEvent':
      return [node.handler];
    case 'IfBranch':
      return node.condition ? [node.condition] : [];
    case 'ForBlock':
      return [node.expression, node.track];
    case 'SwitchBlock':
      return [node.expression];
    case 'SwitchCase':
      return node.expression ? [node.expression] : [];
    case 'LetDeclaration':
      return [node.value];
    default:
      return [];
  }
}

/**
 * Visits template nodes and their child nodes depth-first, parents before children.
 * If `visit` returns `false`, that node's children are skipped. Expressions are not visited;
 * use `templateExpressions()` and `walkExpression()` for those.
 */
export function walkTemplate(
  nodes: readonly TemplateNode[] | readonly AnyTemplateNode[],
  visit: (node: AnyTemplateNode) => unknown,
): void {
  for (const node of nodes) {
    if (visit(node) === false) continue;
    walkTemplate(templateChildren(node), visit);
  }
}

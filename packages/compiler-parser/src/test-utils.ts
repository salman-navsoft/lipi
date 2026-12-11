/**
 * Test helpers: compact, deterministic printers for ASTs. Excluded from the
 * package build.
 * @internal
 */
import type { AnyTemplateNode, Expression, Span, TemplateNode } from '@lipi-js/compiler-ast';

/** Prints an expression fully parenthesized, so precedence is visible. */
export function printExpr(e: Expression): string {
  switch (e.kind) {
    case 'Empty':
      return '<empty>';
    case 'Literal':
      return e.value === undefined ? 'undefined' : JSON.stringify(e.value);
    case 'Array':
      return `[${e.elements.map(printExpr).join(', ')}]`;
    case 'Object':
      return `{${e.entries.map((x) => `${x.quoted ? JSON.stringify(x.key) : x.key}: ${printExpr(x.value)}`).join(', ')}}`;
    case 'This':
      return 'this';
    case 'PropertyRead':
      return e.receiver ? `${printExpr(e.receiver)}${e.optional ? '?.' : '.'}${e.name}` : e.name;
    case 'KeyedRead':
      return `${printExpr(e.receiver)}${e.optional ? '?.' : ''}[${printExpr(e.key)}]`;
    case 'Call':
      return `${printExpr(e.callee)}${e.optional ? '?.' : ''}(${e.args.map(printExpr).join(', ')})`;
    case 'Unary':
      return `(${e.operator}${e.operator === 'typeof' ? ' ' : ''}${printExpr(e.operand)})`;
    case 'Binary':
      return `(${printExpr(e.left)} ${e.operator} ${printExpr(e.right)})`;
    case 'Conditional':
      return `(${printExpr(e.condition)} ? ${printExpr(e.whenTrue)} : ${printExpr(e.whenFalse)})`;
    case 'NonNull':
      return `${printExpr(e.expression)}!`;
    case 'Pipe':
      return `(${printExpr(e.input)} | ${e.name}${e.args.map((a) => `:${printExpr(a)}`).join('')})`;
    case 'Arrow':
      return `((${e.params.map((p) => p.name).join(', ')}) => ${printExpr(e.body)})`;
    case 'Assignment':
      return `(${printExpr(e.target)} = ${printExpr(e.value)})`;
    case 'Sequence':
      return e.expressions.map(printExpr).join('; ');
    case 'Interpolation':
      return e.strings
        .map(
          (s, i) =>
            JSON.stringify(s) +
            (i < e.expressions.length ? ` {{${printExpr(e.expressions[i] as Expression)}}} ` : ''),
        )
        .join('');
  }
}

const sp = (s: Span): string => `[${s.start},${s.end}]`;

/** Indented outline of a template tree, including spans. */
export function printTemplate(
  nodes: readonly TemplateNode[] | readonly AnyTemplateNode[],
  depth = 0,
): string {
  const pad = '  '.repeat(depth);
  const out: string[] = [];
  for (const n of nodes) {
    switch (n.kind) {
      case 'Element': {
        out.push(`${pad}<${n.name}>${n.selfClosing ? ' (self-closing)' : ''} ${sp(n.span)}`);
        out.push(
          printTemplate(
            [
              ...n.attributes,
              ...n.inputs,
              ...n.outputs,
              ...n.twoWayBindings,
              ...n.references,
              ...n.structural,
            ],
            depth + 2,
          ),
        );
        out.push(printTemplate(n.children, depth + 1));
        break;
      }
      case 'Text':
        out.push(`${pad}text ${JSON.stringify(n.value)} ${sp(n.span)}`);
        break;
      case 'BoundText':
        out.push(`${pad}bound-text ${printExpr(n.value)}${sp(n.span)}`);
        break;
      case 'Comment':
        out.push(`${pad}comment ${JSON.stringify(n.value)} ${sp(n.span)}`);
        break;
      case 'IfBlock':
        out.push(`${pad}@if-block ${sp(n.span)}`);
        out.push(printTemplate(n.branches, depth + 1));
        break;
      case 'IfBranch':
        out.push(
          `${pad}branch ${n.condition ? printExpr(n.condition) : '(else)'}${n.alias ? ` as ${n.alias.name}` : ''} ${sp(n.span)}`,
        );
        out.push(printTemplate(n.children, depth + 1));
        break;
      case 'ForBlock':
        out.push(
          `${pad}@for ${n.item.name} of ${printExpr(n.expression)}; track ${printExpr(n.track)}${n.contextVariables.map((v) => `; let ${v.name} = ${v.value}`).join('')} ${sp(n.span)}`,
        );
        out.push(printTemplate(n.children, depth + 1));
        if (n.empty) {
          out.push(`${pad}@empty ${sp(n.empty.span)}`);
          out.push(printTemplate(n.empty.children, depth + 1));
        }
        break;
      case 'SwitchBlock':
        out.push(`${pad}@switch ${printExpr(n.expression)} ${sp(n.span)}`);
        out.push(printTemplate(n.cases, depth + 1));
        break;
      case 'SwitchCase':
        out.push(
          `${pad}${n.expression ? `@case ${printExpr(n.expression)}` : '@default'} ${sp(n.span)}`,
        );
        out.push(printTemplate(n.children, depth + 1));
        break;
      case 'LetDeclaration':
        out.push(`${pad}@let ${n.name} = ${printExpr(n.value)} ${sp(n.span)}`);
        break;
      case 'TextAttribute':
        out.push(`${pad}${n.name}=${JSON.stringify(n.value)}`);
        break;
      case 'BoundAttribute':
        out.push(`${pad}[${n.type} ${n.name}${n.unit ? `.${n.unit}` : ''}]=${printExpr(n.value)}`);
        break;
      case 'BoundEvent':
        out.push(
          `${pad}(${n.target ? `${n.target}:` : ''}${n.name}${n.modifiers.map((m) => `.${m}`).join('')})=${printExpr(n.handler)}`,
        );
        break;
      case 'TwoWayBinding':
        out.push(`${pad}[(${n.name})]=${printExpr(n.value)}`);
        break;
      case 'Reference':
        out.push(`${pad}#${n.name}${n.value ? `=${n.value}` : ''}`);
        break;
      case 'StructuralAttribute':
        out.push(`${pad}*${n.name}=${JSON.stringify(n.value)}`);
        break;
      case 'ForEmpty':
        out.push(`${pad}@empty`);
        break;
    }
  }
  return out.filter((l) => l !== '').join('\n');
}

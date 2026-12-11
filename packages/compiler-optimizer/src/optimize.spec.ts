import { describe, expect, it } from 'vitest';
import type { Element, TemplateNode } from '@lipi-js/compiler-ast';
import { parseTemplate } from '@lipi-js/compiler-parser';
import { constantValue, optimizeTemplate } from './index.js';

function optimize(template: string, preserveWhitespace = false): TemplateNode[] {
  return optimizeTemplate(parseTemplate(template).nodes, { preserveWhitespace });
}
const kinds = (nodes: readonly TemplateNode[]): string[] =>
  nodes.map((n) =>
    n.kind === 'Text'
      ? `Text(${JSON.stringify(n.value)})`
      : n.kind === 'Element'
        ? `<${n.name}>`
        : n.kind,
  );

describe('optimizeTemplate', () => {
  it('removes indentation-only text and collapses other whitespace', () => {
    const [div] = optimize('<div>\n  <b>a</b> <i>b</i>\n  some   text\n</div>') as [Element];
    expect(kinds(div.children)).toEqual(['<b>', 'Text(" ")', '<i>', 'Text(" some text ")']);
  });

  it('keeps whitespace in <pre>, <textarea> and when asked to', () => {
    const [pre] = optimize('<pre>\n a  b\n</pre>') as [Element];
    expect(kinds(pre.children)).toEqual(['Text("\\n a  b\\n")']);
    const nodes = optimize('<p>\n  x  </p>', true);
    expect(kinds((nodes[0] as Element).children)).toEqual(['Text("\\n  x  ")']);
  });

  it('removes comments and merges the text around them', () => {
    const [p] = optimize('<p>a <!-- c --> {{ b }}</p>') as [Element];
    expect(p.children).toHaveLength(1);
    expect(p.children[0]?.kind).toBe('BoundText');
  });

  it('folds constant interpolations into static text', () => {
    const [p] = optimize("<p>{{ 1 + 2 }} {{ 'a' + 'b' }} {{ null }}</p>") as [Element];
    expect(kinds(p.children)).toEqual(['Text("3 ab ")']);
  });

  it('turns constant [attr.x] bindings into static attributes', () => {
    const [div] = optimize(
      '<div [attr.role]="\'button\'" [attr.hidden]="null" [attr.x]="y"></div>',
    ) as [Element];
    expect(div.attributes.map((a) => [a.name, a.value])).toEqual([['role', 'button']]);
    expect(div.inputs.map((b) => b.name)).toEqual(['x']);
  });

  it('applies to nested blocks', () => {
    const [block] = optimize('@if (a) {\n  <!-- x -->\n  {{ 2 * 3 }}\n}');
    if (block?.kind !== 'IfBlock') throw new Error('expected @if');
    expect(kinds(block.branches[0]?.children ?? [])).toEqual(['Text(" 6 ")']);
  });
});

describe('constantValue', () => {
  const value = (src: string): unknown => {
    const [node] = parseTemplate(`{{ ${src} }}`).nodes;
    if (node?.kind !== 'BoundText') throw new Error('expected bound text');
    return constantValue(node.value.expressions[0] as never);
  };
  it.each<[string, unknown]>([
    ['1 + 2 * 3', 7],
    ["'a' + 1", 'a1'],
    ['!true', false],
    ['typeof 1', 'number'],
    ['true ? 1 : 2', 1],
    ['null ?? 5', 5],
    ['false && x', false],
    ['1 === 1', true],
  ])('%s → %j', (src, expected) => {
    expect(value(src)).toBe(expected);
  });
  it('is not constant when reading names', () => {
    expect(typeof value('a + 1')).toBe('symbol');
  });
});

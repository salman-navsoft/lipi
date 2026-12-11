/**
 * Randomised robustness test: the parser must never throw, and every span it
 * produces must lie within the source and within its parent node.
 */
import { describe, expect, it } from 'vitest';
import {
  templateChildren,
  templateExpressions,
  walkExpression,
  type AnyTemplateNode,
  type Span,
} from '@lipi-js/compiler-ast';
import { parseTemplate } from './index.js';

const FRAGMENTS = [
  '<div>',
  '</div>',
  '<p a="1">',
  '</p>',
  '<span>',
  '</span>',
  '<br>',
  '</br>',
  '<img/>',
  '<app-x/>',
  '{{ a + b }}',
  '{{ f(x) | p:1 }}',
  '{{',
  '}}',
  '@if (x) {',
  '@else {',
  '@else if (y) {',
  '}',
  '{',
  '@for (i of xs; track i.id; let n = $index) {',
  '@empty {',
  '@switch (a) {',
  '@case (1) {',
  '@default {',
  '@let v = 1;',
  '@let',
  '@foo {',
  '&amp;',
  '&nope;',
  '&#64;',
  '&#0;',
  'text',
  ' ',
  '\n',
  '\r\n',
  '<!-- c -->',
  '<!--',
  '<input [x]="y" (z)="w()" #r [(m)]="v" *s="t">',
  '<a [x]="a &amp;&amp; b">',
  '</a>',
  '<style>',
  '</style>',
  '<textarea>',
  '</textarea>',
  '<script>',
  '</script>',
  'é😀',
  '<',
  '@',
  '"',
  "'",
  '(',
  ')',
  '[',
  ']',
  '=',
  '/',
  '>',
  '<svg><path/></svg>',
];

function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomTemplate(seed: number): string {
  const rand = prng(seed);
  let out = '';
  const parts = 1 + Math.floor(rand() * 40);
  for (let i = 0; i < parts; i++) {
    out +=
      rand() < 0.85
        ? (FRAGMENTS[Math.floor(rand() * FRAGMENTS.length)] as string)
        : String.fromCharCode(32 + Math.floor(rand() * 95));
  }
  return out;
}

function within(inner: Span, outer: Span): boolean {
  return inner.start >= outer.start && inner.end <= outer.end && inner.start <= inner.end;
}

function checkTree(
  nodes: readonly AnyTemplateNode[],
  parent: Span,
  length: number,
  label: string,
): void {
  for (const node of nodes) {
    const nodeSpan = node.span;
    expect(
      within(nodeSpan, parent),
      `${label}: ${node.kind} ${JSON.stringify(nodeSpan)} outside parent ${JSON.stringify(parent)}`,
    ).toBe(true);
    for (const expr of templateExpressions(node)) {
      walkExpression(expr, (e) => {
        expect(
          e.span.start <= e.span.end && e.span.end <= length,
          `${label}: bad expression span`,
        ).toBe(true);
      });
    }
    checkTree(templateChildren(node), nodeSpan, length, label);
  }
}

describe('parser robustness', () => {
  it('never throws and produces consistent spans for random input', () => {
    for (let seed = 1; seed <= 2000; seed++) {
      const template = randomTemplate(seed);
      const label = `seed ${seed}: ${JSON.stringify(template)}`;
      let result: ReturnType<typeof parseTemplate> | undefined;
      expect(() => (result = parseTemplate(template)), label).not.toThrow();
      if (!result) continue;
      for (const d of result.diagnostics) {
        expect(
          d.span.start <= d.span.end && d.span.end <= template.length,
          `${label}: diagnostic span`,
        ).toBe(true);
      }
      checkTree(result.nodes, { start: 0, end: template.length }, template.length, label);
    }
  });
});

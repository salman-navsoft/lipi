/**
 * Invalid-template fixtures: every case asserts the diagnostic code, a
 * message fragment and the exact source span (as the text it covers).
 */
import { describe, expect, it } from 'vitest';
import type { Element, IfBlock } from '@lipi-js/compiler-ast';
import { parseTemplate } from './index.js';

interface Fixture {
  template: string;
  code: string;
  message: string;
  /** The exact source text covered by the diagnostic span. */
  covers: string;
}

function check({ template, code, message, covers }: Fixture): void {
  const { diagnostics } = parseTemplate(template);
  const match = diagnostics.find((d) => d.code === code);
  expect(
    match,
    `no ${code} in ${JSON.stringify(diagnostics.map((d) => `${d.code} ${d.message}`))}`,
  ).toBeDefined();
  if (!match) return;
  expect(match.message).toContain(message);
  expect(template.slice(match.span.start, match.span.end)).toBe(covers);
  expect(match.severity).toBe('error');
}

describe('lexer errors', () => {
  it.each<Fixture>([
    {
      template: '<div',
      code: 'LIPI-1001',
      message: 'Unterminated start tag <div>',
      covers: '<div',
    },
    {
      template: '<div class="a" <p>',
      code: 'LIPI-1001',
      message: "missing '>' before '<'",
      covers: '<div class="a" ',
    },
    { template: '<div ="x">', code: 'LIPI-1002', message: "Unexpected character '='", covers: '=' },
    {
      template: '<div a="x>',
      code: 'LIPI-1002',
      message: "Unterminated value of attribute 'a'",
      covers: '"x>',
    },
    { template: '<div a=>', code: 'LIPI-1002', message: "has '=' but no value", covers: 'a=' },
    {
      template: '<p>&nope;</p>',
      code: 'LIPI-1003',
      message: "Unknown HTML entity '&nope;'",
      covers: '&nope;',
    },
    {
      template: '<p title="&nope;"></p>',
      code: 'LIPI-1003',
      message: 'Unknown HTML entity',
      covers: '&nope;',
    },
    { template: '<p>{{ a </p>', code: 'LIPI-1004', message: "missing '}}'", covers: '{{ a ' },
    { template: '<!-- open', code: 'LIPI-1005', message: "missing '-->'", covers: '<!-- open' },
    { template: '@if (a {x}', code: 'LIPI-1006', message: "missing ')'", covers: '@if (' },
    {
      template: '@if (a) x',
      code: 'LIPI-1006',
      message: "must be followed by '{'",
      covers: '@if (a) ',
    },
    { template: 'mail a@b.c', code: 'LIPI-1006', message: "must be followed by '{'", covers: '@b' },
    {
      template: '@let = 1;',
      code: 'LIPI-1007',
      message: '@let must be followed by a name',
      covers: '@let ',
    },
    {
      template: '@let x 1;',
      code: 'LIPI-1007',
      message: "must be followed by '='",
      covers: '@let x ',
    },
    {
      template: '@let x = 1',
      code: 'LIPI-1007',
      message: "missing a terminating ';'",
      covers: '@let x = 1',
    },
    {
      template: '<div></div x>',
      code: 'LIPI-1008',
      message: "Invalid closing tag </div>: expected '>'",
      covers: '</div ',
    },
    {
      template: '</ >',
      code: 'LIPI-1008',
      message: "expected a tag name after '</'",
      covers: '</ ',
    },
    {
      template: '<p>&#0;</p>',
      code: 'LIPI-1009',
      message: 'not denote a valid character',
      covers: '&#0;',
    },
    {
      template: '<p>&#xD800;</p>',
      code: 'LIPI-1009',
      message: 'not denote a valid character',
      covers: '&#xD800;',
    },
  ])('$code: $template', check);
});

describe('element and attribute errors', () => {
  it.each<Fixture>([
    {
      template: '<div></span></div>',
      code: 'LIPI-1101',
      message: 'Unexpected closing tag </span>',
      covers: '</span>',
    },
    { template: '</p>', code: 'LIPI-1101', message: 'no matching open element', covers: '</p>' },
    {
      template: '<div><p>x</div>',
      code: 'LIPI-1102',
      message: 'Unclosed element <p>',
      covers: '<p>',
    },
    { template: '<div>', code: 'LIPI-1102', message: 'Unclosed element <div>', covers: '<div>' },
    {
      template: '@if (a) {<b>}',
      code: 'LIPI-1102',
      message: 'Unclosed element <b>',
      covers: '<b>',
    },
    { template: '<br></br>', code: 'LIPI-1103', message: 'void element', covers: '</br>' },
    { template: '<div />', code: 'LIPI-1104', message: 'cannot be self-closed', covers: '<div />' },
    {
      template: '<a b="1" b="2"></a>',
      code: 'LIPI-1105',
      message: "Duplicate attribute 'b'",
      covers: 'b',
    },
    {
      template: '<a [x]></a>',
      code: 'LIPI-1106',
      message: "Property binding '[x]' requires a value",
      covers: '[x]',
    },
    {
      template: '<a (click)=""></a>',
      code: 'LIPI-1106',
      message: 'requires a value',
      covers: '(click)=""',
    },
    {
      template: '<a []="x"></a>',
      code: 'LIPI-1106',
      message: 'Invalid property binding',
      covers: '[]',
    },
    {
      template: '<a [x.y]="1"></a>',
      code: 'LIPI-1106',
      message: "Invalid property binding '[x.y]'",
      covers: '[x.y]',
    },
    {
      template: '<a [attr.]="1"></a>',
      code: 'LIPI-1106',
      message: "expected a name after 'attr.'",
      covers: '[attr.]',
    },
    {
      template: '<a [style.a.b.c]="1"></a>',
      code: 'LIPI-1106',
      message: 'Invalid style binding',
      covers: '[style.a.b.c]',
    },
    {
      template: '<a (body:click)="f()"></a>',
      code: 'LIPI-1106',
      message: "Unknown event target 'body'",
      covers: '(body:click)',
    },
    {
      template: '<a (key..x)="f()"></a>',
      code: 'LIPI-1106',
      message: 'Invalid event binding',
      covers: '(key..x)',
    },
    { template: '<a [x="1"></a>', code: 'LIPI-1106', message: 'Malformed binding', covers: '[x' },
    {
      template: '<a #1x></a>',
      code: 'LIPI-1106',
      message: 'Invalid reference name',
      covers: '#1x',
    },
    {
      template: '<a #r="a-b"></a>',
      code: 'LIPI-1106',
      message: "Invalid exportAs name 'a-b'",
      covers: 'a-b',
    },
    {
      template: '<a [(v)]="f()"></a>',
      code: 'LIPI-1106',
      message: 'must be a property or signal',
      covers: 'f()',
    },
    {
      template: '<a [(v)]="a?.b"></a>',
      code: 'LIPI-1106',
      message: 'must be a property or signal',
      covers: 'a?.b',
    },
    {
      template: '<a *x="1" *y="2"></a>',
      code: 'LIPI-1106',
      message: 'only one structural directive',
      covers: '*y',
    },
    {
      template: '<script>alert(1)</script>',
      code: 'LIPI-1107',
      message: 'not allowed',
      covers: '<script>',
    },
    {
      template: '<div>@if (a) {</div>}',
      code: 'LIPI-1108',
      message: 'cannot close an element opened outside the @if block',
      covers: '</div>',
    },
  ])('$code: $template', check);

  it('removes <script> from the AST', () => {
    expect(
      parseTemplate('<script>x</script><p></p>').nodes.map((n) => n.kind === 'Element' && n.name),
    ).toEqual(['p']);
  });
});

describe('block errors', () => {
  it.each<Fixture>([
    { template: '@foo {}', code: 'LIPI-1201', message: 'Unknown block @foo', covers: '@foo' },
    { template: 'a } b', code: 'LIPI-1202', message: "Unexpected '}'", covers: '}' },
    {
      template: '@if (a) {',
      code: 'LIPI-1203',
      message: "Unclosed block @if: missing '}'",
      covers: '@if (a) {',
    },
    {
      template: '@for (x of y; track x) {',
      code: 'LIPI-1203',
      message: 'Unclosed block @for',
      covers: '@for (x of y; track x) {',
    },
    {
      template: '@else {x}',
      code: 'LIPI-1204',
      message: '@else must directly follow an @if',
      covers: '@else {',
    },
    {
      template: '@if (a) {} <p></p> @else {x}',
      code: 'LIPI-1204',
      message: 'must directly follow',
      covers: '@else {',
    },
    {
      template: '@if (a) {} @else {} @else {}',
      code: 'LIPI-1204',
      message: '@else cannot follow an @else block',
      covers: '@else {',
    },
    {
      template: '@if (a) {} @else {} @else if (b) {}',
      code: 'LIPI-1204',
      message: '@else if cannot follow an @else',
      covers: '@else if (b) {',
    },
    {
      template: '@empty {}',
      code: 'LIPI-1204',
      message: '@empty must directly follow an @for',
      covers: '@empty {',
    },
    {
      template: '@for (x of y; track x) {} @empty {} @empty {}',
      code: 'LIPI-1204',
      message: 'can only have one @empty',
      covers: '@empty {',
    },
    {
      template: '@case (1) {}',
      code: 'LIPI-1204',
      message: 'directly inside an @switch',
      covers: '@case (1) {',
    },
    {
      template: '@switch (a) { <div>@case (1) {}</div> }',
      code: 'LIPI-1204',
      message: 'directly inside an @switch',
      covers: '@case (1) {',
    },
    { template: '@if {}', code: 'LIPI-1205', message: '@if requires a condition', covers: '@if {' },
    {
      template: '@if (a; as) {}',
      code: 'LIPI-1205',
      message: "Unrecognized @if parameter 'as'",
      covers: 'as',
    },
    {
      template: '@if (a; as b; as c) {}',
      code: 'LIPI-1205',
      message: "only have one 'as' alias",
      covers: 'as c',
    },
    {
      template: '@if (a) {} @else (b) {}',
      code: 'LIPI-1205',
      message: '@else does not take parameters',
      covers: '@else (b) {',
    },
    {
      template: '@for {}',
      code: 'LIPI-1205',
      message: '@for requires parameters',
      covers: '@for {',
    },
    {
      template: '@for (x in y; track x) {}',
      code: 'LIPI-1205',
      message: "Expected '@for (item of collection",
      covers: 'x in y',
    },
    {
      template: '@for (x of y) {}',
      code: 'LIPI-1205',
      message: "requires a 'track' expression",
      covers: '@for (x of y) {',
    },
    {
      template: '@for (x of y; track a; track b) {}',
      code: 'LIPI-1205',
      message: "only have one 'track'",
      covers: 'track b',
    },
    {
      template: '@for (x of y; track x; let i = $idx) {}',
      code: 'LIPI-1205',
      message: "Unknown @for context variable '$idx'",
      covers: 'i = $idx',
    },
    {
      template: '@for (x of y; track x; let x = $index) {}',
      code: 'LIPI-1205',
      message: "Duplicate @for variable name 'x'",
      covers: 'x = $index',
    },
    {
      template: '@for (x of y; track x; let i) {}',
      code: 'LIPI-1205',
      message: "Invalid @for alias 'i'",
      covers: 'i',
    },
    {
      template: '@for (x of y; trak x) {}',
      code: 'LIPI-1205',
      message: "Unrecognized @for parameter 'trak x'",
      covers: 'trak x',
    },
    {
      template: '@switch {}',
      code: 'LIPI-1205',
      message: '@switch requires an expression',
      covers: '@switch {',
    },
    {
      template: '@switch (a) { @case {} }',
      code: 'LIPI-1205',
      message: '@case requires an expression',
      covers: '@case {',
    },
    {
      template: '@switch (a) { <p></p> }',
      code: 'LIPI-1206',
      message: 'Only @case and @default',
      covers: '<p></p>',
    },
    {
      template: '@switch (a) { text }',
      code: 'LIPI-1206',
      message: 'Only @case and @default',
      covers: ' text ',
    },
    {
      template: '@switch (a) { @default {} @default {} }',
      code: 'LIPI-1206',
      message: 'only have one @default',
      covers: '@default {',
    },
  ])('$code: $template', check);
});

describe('expression errors inside templates', () => {
  it.each<Fixture>([
    { template: '<p>{{ }}</p>', code: 'LIPI-1307', message: 'empty', covers: ' ' },
    {
      template: '<p>{{ a = 1 }}</p>',
      code: 'LIPI-1303',
      message: 'cannot contain assignments',
      covers: '=',
    },
    {
      template: '<a (click)="x | json"></a>',
      code: 'LIPI-1304',
      message: 'Pipes are not allowed',
      covers: '|',
    },
    {
      template: '<a [x]="new A()"></a>',
      code: 'LIPI-1302',
      message: "'new' is not supported",
      covers: 'new',
    },
    {
      template: '@if (a &&) {}',
      code: 'LIPI-1301',
      message: 'Unexpected end of expression',
      covers: '',
    },
    {
      template: '@let x = a +;',
      code: 'LIPI-1301',
      message: 'Unexpected end of expression',
      covers: '',
    },
    {
      template: '<a [x]="a &amp;&amp;"></a>',
      code: 'LIPI-1301',
      message: 'Unexpected end of expression',
      covers: '',
    },
  ])('$code: $template', check);

  it('places zero-width "end of expression" spans right after the expression', () => {
    const { diagnostics } = parseTemplate('<a [x]="a &amp;&amp;"></a>');
    expect(diagnostics[0]?.span).toEqual({ start: 20, end: 20 }); // the closing quote
  });
});

describe('error recovery', () => {
  it('reports several independent errors in one pass', () => {
    const { diagnostics } = parseTemplate(
      '<p>{{ a = 1 }}</p>\n<div [x]></div>\n@for (x of y) {}\n<br></br>\n@foo {}',
    );
    expect(diagnostics.map((d) => d.code)).toEqual([
      'LIPI-1303',
      'LIPI-1106',
      'LIPI-1205',
      'LIPI-1103',
      'LIPI-1201',
    ]);
  });

  it('keeps building the tree after errors', () => {
    const { nodes } = parseTemplate('<ul><li>a<li>b</ul><p>after</p>');
    expect(nodes.map((n) => (n as Element).name)).toEqual(['ul', 'p']);
    const ul = nodes[0] as Element;
    expect((ul.children[0] as Element).name).toBe('li');
  });

  it('closes unclosed elements at the end of their block', () => {
    const { nodes } = parseTemplate('@if (a) {<b>x} <i>y</i>');
    const block = nodes[0] as IfBlock;
    expect((block.branches[0]?.children[0] as Element).name).toBe('b');
    expect((nodes[2] as Element).name).toBe('i');
  });

  it('drops the body of misplaced and unknown blocks but continues', () => {
    const { nodes, diagnostics } = parseTemplate('@else {<p>x</p>} @foo {y} <i></i>');
    expect(diagnostics.map((d) => d.code)).toEqual(['LIPI-1204', 'LIPI-1201']);
    expect(nodes.filter((n) => n.kind === 'Element').map((n) => n.name)).toEqual(['i']);
  });

  it('never throws on malformed input', () => {
    for (const input of [
      '<',
      '@',
      '{{',
      '}}',
      '<a [',
      '<a (x)="',
      '@for (',
      '@let',
      '&#',
      '</',
      '<!--',
      '@switch (a) {@case',
    ]) {
      expect(() => parseTemplate(input)).not.toThrow();
    }
  });
});

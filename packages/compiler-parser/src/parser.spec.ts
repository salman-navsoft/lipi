import { describe, expect, it } from 'vitest';
import type { Element, ForBlock, IfBlock, SwitchBlock, TemplateNode } from '@lipi-js/compiler-ast';
import { parseTemplate } from './index.js';
import { printTemplate } from './test-utils.js';

function parseOk(template: string): TemplateNode[] {
  const { nodes, diagnostics } = parseTemplate(template);
  expect(diagnostics, `diagnostics for:\n${template}`).toEqual([]);
  return nodes;
}

function outline(template: string): string {
  return printTemplate(parseOk(template));
}

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- typed test accessor
function first<T extends TemplateNode>(template: string): T {
  return parseOk(template)[0] as T;
}

describe('elements and text', () => {
  it('parses nested elements, text and comments', () => {
    expect(outline('<div><p>Hi</p><!-- note --><span></span></div>')).toBe(
      [
        '<div> [0,46]',
        '  <p> [5,14]',
        '    text "Hi" [8,10]',
        '  comment " note " [14,27]',
        '  <span> [27,40]',
      ].join('\n'),
    );
  });

  it('records start/end tag and name spans', () => {
    const el = first<Element>('<section  id="a">x</section >');
    expect(el.startTagSpan).toEqual({ start: 0, end: 17 });
    expect(el.endTagSpan).toEqual({ start: 18, end: 29 });
    expect(el.nameSpan).toEqual({ start: 1, end: 8 });
    expect(el.span).toEqual({ start: 0, end: 29 });
  });

  it('handles void elements without closing tags', () => {
    expect(outline('<p>a<br>b<img src="x.png"><input disabled></p>')).toBe(
      [
        '<p> [0,46]',
        '  text "a" [3,4]',
        '  <br> [4,8]',
        '  text "b" [8,9]',
        '  <img> [9,26]',
        '      src="x.png"',
        '  <input> [26,42]',
        '      disabled=""',
      ].join('\n'),
    );
  });

  it('allows self-closing void, custom, namespaced and SVG elements', () => {
    const nodes = parseOk('<br/><app-card /><svg><path d="M0"/><circle r="1"/></svg><x:y/>');
    expect(nodes.map((n) => (n as Element).selfClosing)).toEqual([true, true, false, true]);
  });

  it('closes tags case-insensitively and keeps the written case', () => {
    const el = first<Element>('<DIV></div>');
    expect(el.name).toBe('DIV');
    expect(first<Element>('<svg><foreignObject></foreignObject></svg>').children[0]).toMatchObject({
      name: 'foreignObject',
    });
  });

  it('decodes entities in text and attribute values', () => {
    const el = first<Element>(
      '<p title="a &amp; b">&lt;tag&gt; &copy; &#64; &#x7B;&#125; a & b</p>',
    );
    expect(el.attributes[0]?.value).toBe('a & b');
    expect(el.children[0]).toMatchObject({ kind: 'Text', value: '<tag> © @ {} a & b' });
  });

  it('treats a < that does not start a tag as text', () => {
    expect(first<Element>('<p>a < b</p>').children[0]).toMatchObject({ value: 'a < b' });
  });

  it('keeps raw text in <style> and escapable raw text in <textarea>', () => {
    const style = first<Element>('<style>a > b { color: red } @media x { } {{ no }}</style>');
    expect(style.children).toEqual([
      {
        kind: 'Text',
        value: 'a > b { color: red } @media x { } {{ no }}',
        span: { start: 7, end: 49 },
      },
    ]);
    const textarea = first<Element>('<textarea><b> &amp; {{ v }}</textarea>');
    expect(printTemplate(textarea.children)).toBe('bound-text "<b> & " {{v}} ""[10,27]');
  });

  it('accepts attributes with all quoting styles', () => {
    const el = first<Element>(`<input a="1" b='2' c=3 d e = "5">`);
    expect(el.attributes.map((a) => [a.name, a.value])).toEqual([
      ['a', '1'],
      ['b', '2'],
      ['c', '3'],
      ['d', ''],
      ['e', '5'],
    ]);
    expect(el.attributes[4]?.valueSpan).toEqual({ start: 30, end: 31 });
  });
});

describe('bindings', () => {
  it('classifies every binding form', () => {
    const template =
      '<input id="x" [value]="name()" [attr.aria-label]="label" [class.active]="on" [class]="classes"' +
      ' [style.width.px]="w" [style.color]="c" [style]="styles" (click)="go($event)"' +
      ' (keydown.enter)="submit()" (window:resize)="onResize()" [(ngModel)]="model" #box #f="ngForm"' +
      ' title="Hello {{ who }}!">';
    const el = first<Element>(template);
    expect(printTemplate([el])).toBe(
      [
        `<input> [0,${template.length}]`,
        '    id="x"',
        '    [property value]=name()',
        '    [attribute aria-label]=label',
        '    [class active]=on',
        '    [classMap ]=classes',
        '    [style width.px]=w',
        '    [style color]=c',
        '    [styleMap ]=styles',
        '    [property title]="Hello " {{who}} "!"',
        '    (click)=go($event)',
        '    (keydown.enter)=submit()',
        '    (window:resize)=onResize()',
        '    [(ngModel)]=model',
        '    #box',
        '    #f=ngForm',
      ].join('\n'),
    );
  });

  it('maps expression spans inside attribute values back to the source', () => {
    const el = first<Element>('<b [title]="a &amp;&amp; b"></b>');
    const value = el.inputs[0]?.value;
    expect(value?.kind).toBe('Binary');
    if (value?.kind !== 'Binary') return;
    expect(value.operator).toBe('&&');
    expect(value.span).toEqual({ start: 12, end: 26 });
    expect(value.right.span).toEqual({ start: 25, end: 26 });
  });

  it('parses event handlers as actions', () => {
    const el = first<Element>('<button (click)="count = count + 1; save()"></button>');
    expect(printTemplate(el.outputs)).toBe('(click)=(count = (count + 1)); save()');
  });
});

describe('structural directives (microsyntax)', () => {
  it('wraps the element in an <ng-template> with desugared bindings', () => {
    expect(outline('<p *ngIf="show(); else other">x</p>')).toBe(
      [
        '<ng-template> [0,35]',
        '    [property ngIf]=show()',
        '    [property ngIfElse]=other',
        '    *ngIf="show(); else other"',
        '  <p> [0,35]',
        '    text "x" [30,31]',
      ].join('\n'),
    );
  });

  it('desugars let, of, as and keyed expressions', () => {
    expect(
      outline('<li *ngFor="let item of items(); let i = index, trackBy: byId">{{ i }}</li>'),
    ).toBe(
      [
        '<ng-template> [0,75]',
        '    ngFor=""',
        '    let-item="$implicit"',
        '    let-i="index"',
        '    [property ngForOf]=items()',
        '    [property ngForTrackBy]=byId',
        '    *ngFor="let item of items(); let i = index, trackBy: byId"',
        '  <li> [0,75]',
        '    bound-text "" {{i}} ""[63,70]',
      ].join('\n'),
    );
    expect(outline('<b *ngIf="user() as u">{{ u.name }}</b>').split('\n').slice(0, 3)).toEqual([
      '<ng-template> [0,39]',
      '    let-u="ngIf"',
      '    [property ngIf]=user()',
    ]);
  });

  it('maps expression spans into the attribute value', () => {
    const [tpl] = parseOk('<p *ngIf="a &amp;&amp; b"></p>') as [Element];
    const value = tpl.inputs[0]?.value;
    expect(value?.kind).toBe('Binary');
    expect(value?.span).toEqual({ start: 10, end: 24 });
  });

  it('reports malformed microsyntax', () => {
    const { diagnostics } = parseTemplate('<p *ngFor="let ; of items"></p>');
    expect(diagnostics.map((d) => d.code)).toContain('LIPI-1106');
  });
});

describe('interpolation', () => {
  it('splits text into strings and expressions', () => {
    const el = first<Element>('<h2>Count: {{ count() }} of {{total}}</h2>');
    expect(printTemplate(el.children)).toBe(
      'bound-text "Count: " {{count()}} " of " {{total}} ""[4,37]',
    );
  });

  it('records expression spans inside interpolations', () => {
    const el = first<Element>('<p>{{ user.name }}</p>');
    const node = el.children[0];
    if (node?.kind !== 'BoundText') throw new Error('expected bound text');
    expect(node.value.expressions[0]?.span).toEqual({ start: 6, end: 15 });
  });

  it('ignores }} inside strings', () => {
    const el = first<Element>("<p>{{ '}}' + a }}</p>");
    expect(printTemplate(el.children)).toBe('bound-text "" {{("}}" + a)}} ""[3,17]');
  });
});

describe('@if / @else', () => {
  it('parses branches with conditions and aliases', () => {
    expect(
      outline('@if (user(); as u) {<p>{{u.name}}</p>} @else if (loading()) {…} @else {none}'),
    ).toBe(
      [
        '@if-block [0,76]',
        '  branch user() as u [0,38]',
        '    <p> [20,37]',
        '      bound-text "" {{u.name}} ""[23,33]',
        '  branch loading() [39,63]',
        '    text "…" [61,62]',
        '  branch (else) [64,76]',
        '    text "none" [71,75]',
      ].join('\n'),
    );
  });

  it('allows whitespace and comments between connected blocks', () => {
    const block = first<IfBlock>('@if (a) {x}\n  <!-- c -->\n  @else {y}');
    expect(block.branches).toHaveLength(2);
    expect(parseOk('@if (a) {x}\n  @else {y}')).toHaveLength(1);
  });

  it('nests blocks inside elements and elements inside blocks', () => {
    expect(outline('<ul>@if (a) {<li>@if (b) {x}</li>}</ul>')).toBe(
      [
        '<ul> [0,39]',
        '  @if-block [4,34]',
        '    branch a [4,34]',
        '      <li> [13,33]',
        '        @if-block [17,28]',
        '          branch b [17,28]',
        '            text "x" [26,27]',
      ].join('\n'),
    );
  });
});

describe('@for / @empty', () => {
  it('parses item, collection, track and context variables', () => {
    expect(
      outline(
        '@for (item of items(); track item.id; let i = $index, last = $last) {<li>{{i}}</li>} @empty {<p>none</p>}',
      ),
    ).toBe(
      [
        '@for item of items(); track item.id; let i = $index; let last = $last [0,105]',
        '  <li> [69,83]',
        '    bound-text "" {{i}} ""[73,78]',
        '@empty [85,105]',
        '  <p> [93,104]',
        '    text "none" [96,100]',
      ].join('\n'),
    );
  });

  it('accepts track before let and track $index', () => {
    const block = first<ForBlock>('@for (x of xs; let e = $even; track $index) {}');
    expect(block.contextVariables).toEqual([
      { name: 'e', value: '$even', span: { start: 19, end: 20 } },
    ]);
    expect(block.item.span).toEqual({ start: 6, end: 7 });
  });
});

describe('@switch', () => {
  it('parses cases and default, ignoring whitespace between them', () => {
    expect(outline('@switch (mode) {\n  @case ("a") {A}\n  @case (b) {B}\n  @default {D}\n}')).toBe(
      [
        '@switch mode [0,67]',
        '  @case "a" [19,34]',
        '    text "A" [32,33]',
        '  @case b [37,50]',
        '    text "B" [48,49]',
        '  @default [53,65]',
        '    text "D" [63,64]',
      ].join('\n'),
    );
    expect(first<SwitchBlock>('@switch (x) {}').cases).toEqual([]);
  });
});

describe('@let', () => {
  it('parses declarations', () => {
    expect(outline('@let total = price() * qty; <p>{{ total }}</p>')).toBe(
      [
        '@let total = (price() * qty) [0,27]',
        'text " " [27,28]',
        '<p> [28,46]',
        '  bound-text "" {{total}} ""[31,42]',
      ].join('\n'),
    );
  });

  it('allows ; inside strings in the value', () => {
    expect(outline("@let s = 'a;b';")).toBe('@let s = "a;b" [0,15]');
  });
});

describe('escaping', () => {
  it('uses entities for literal @, { and }', () => {
    const el = first<Element>('<p>mail&#64;host &#123;x&#125;</p>');
    expect(el.children[0]).toMatchObject({ value: 'mail@host {x}' });
  });

  it('treats @ not followed by a letter as text', () => {
    expect(first<Element>('<p>a @ b @1</p>').children[0]).toMatchObject({ value: 'a @ b @1' });
  });
});

describe('the STEP 0 example template', () => {
  it('parses without diagnostics', () => {
    const template = `<div>
  <h1>{{ title }}</h1>
  <h2>Count: {{ count() }}</h2>

  <button (click)="increment()">
    Increase
  </button>

  @if (count() > 10) {
    <p>Maximum reached!</p>
  }
</div>`;
    expect(printTemplate(parseOk(template))).toMatchSnapshot();
  });
});

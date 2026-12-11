import { describe, expect, it } from 'vitest';
import { DiagnosticSink } from './diagnostics.js';
import { tokenize, type Token } from './lexer.js';

function lex(source: string): string[] {
  const sink = new DiagnosticSink();
  return tokenize(source, sink).map((t: Token) => {
    switch (t.type) {
      case 'Text':
        return `Text(${JSON.stringify(t.text.text)})`;
      case 'Interpolation':
        return `Interp(${JSON.stringify(t.expression.text)})`;
      case 'TagOpenStart':
        return `<${t.name}`;
      case 'Attribute':
        return `Attr(${t.name}${t.value === null ? '' : `=${JSON.stringify(t.value.text)}`})`;
      case 'TagOpenEnd':
        return t.selfClosing ? '/>' : '>';
      case 'TagClose':
        return `</${t.name}>`;
      case 'Comment':
        return `Comment(${JSON.stringify(t.value)})`;
      case 'BlockOpen':
        return `@${t.name}(${t.parameters === null ? '-' : JSON.stringify(t.parameters.text)}){`;
      case 'BlockClose':
        return '}';
      case 'Let':
        return `@let ${t.name}=${JSON.stringify(t.value.text)};`;
      case 'EOF':
        return 'EOF';
    }
  });
}

describe('tokenize', () => {
  it('lexes tags, attributes and text', () => {
    expect(lex('<a href="x" b>hi</a>')).toEqual([
      '<a',
      'Attr(href="x")',
      'Attr(b)',
      '>',
      'Text("hi")',
      '</a>',
      'EOF',
    ]);
  });

  it('lexes binding attribute names verbatim', () => {
    expect(lex('<x [(m)]="v" (e.k)="f()" #r *s="t" [attr.a-b]="c"/>')).toEqual([
      '<x',
      'Attr([(m)]="v")',
      'Attr((e.k)="f()")',
      'Attr(#r)',
      'Attr(*s="t")',
      'Attr([attr.a-b]="c")',
      '/>',
      'EOF',
    ]);
  });

  it('splits text around interpolations', () => {
    expect(lex('a {{ b }} c{{d}}')).toEqual([
      'Text("a ")',
      'Interp(" b ")',
      'Text(" c")',
      'Interp("d")',
      'EOF',
    ]);
  });

  it('lexes blocks, @else if, and @let', () => {
    expect(lex('@if (a) {x} @else if(b){y} @else {z} @let v = f(1; 2);')).toEqual([
      '@if("a"){',
      'Text("x")',
      '}',
      'Text(" ")',
      '@else if("b"){',
      'Text("y")',
      '}',
      'Text(" ")',
      '@else(-){',
      'Text("z")',
      '}',
      'Text(" ")',
      '@let v=" f(1; 2)";',
      'EOF',
    ]);
  });

  it('keeps parentheses and strings inside block parameters', () => {
    expect(lex("@if (f(a) && ')' === b) {}")).toEqual(['@if("f(a) && \')\' === b"){', '}', 'EOF']);
  });

  it("does not read '@else ifx' as '@else if'", () => {
    expect(lex('@else ifx {}').some((t) => t.startsWith('@else if'))).toBe(false);
    expect(lex('@else {ifx}')[0]).toBe('@else(-){');
  });

  it('lexes comments', () => {
    expect(lex('<!-- a -- b -->x')).toEqual(['Comment(" a -- b ")', 'Text("x")', 'EOF']);
  });

  it('treats style/script content as raw text', () => {
    expect(lex('<style>}{{x}}<b>@if</style>')).toEqual([
      '<style',
      '>',
      'Text("}{{x}}<b>@if")',
      '</style>',
      'EOF',
    ]);
  });

  it('allows interpolation but not markup in textarea/title', () => {
    expect(lex('<title>a<b>{{c}}</title >')).toEqual([
      '<title',
      '>',
      'Text("a<b>")',
      'Interp("c")',
      '</title>',
      'EOF',
    ]);
  });

  it('records decoded-character offsets for entities', () => {
    const sink = new DiagnosticSink();
    const [text] = tokenize('x&amp;y', sink);
    if (text?.type !== 'Text') throw new Error('expected text');
    expect(text.text.text).toBe('x&y');
    expect(text.text.offsets).toEqual([0, 1, 6, 7]);
  });

  it('handles CRLF and astral characters', () => {
    expect(lex('<p>\r\n😀</p>')).toEqual(['<p', '>', 'Text("\\r\\n😀")', '</p>', 'EOF']);
  });
});

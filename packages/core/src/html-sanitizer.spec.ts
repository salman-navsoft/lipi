// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sanitizeHtml, sanitizeSrcset, sanitizeUrlValue } from './html-sanitizer.js';
import { DomSanitizer, unwrapSafeValue } from './security.js';

describe('sanitizeHtml', () => {
  it('keeps ordinary formatted content', () => {
    const html =
      '<p class="lead">Hello <b>bold</b>, <a href="https://example.com" title="t" target="_blank" rel="noopener">link</a>.</p>' +
      '<ul><li>one</li><li>two</li></ul><img src="/a.png" alt="A" width="10"><table><tbody><tr><td colspan="2">x</td></tr></tbody></table>';
    expect(sanitizeHtml(html)).toBe(html);
  });

  it.each([
    ['<script>alert(1)</script>ok', 'ok'],
    ['<img src=x onerror="alert(1)">', '<img src="x">'],
    ['<a href="javascript:alert(1)">x</a>', '<a href="unsafe:javascript:alert(1)">x</a>'],
    [
      '<a href=" &#14;javascript:alert(1)">x</a>',
      '<a href="unsafe: \u000ejavascript:alert(1)">x</a>',
    ],
    ['<a href="JaVaScRiPt:alert(1)">x</a>', '<a href="unsafe:JaVaScRiPt:alert(1)">x</a>'],
    ['<iframe src="javascript:alert(1)"></iframe>after', 'after'],
    ['<svg><script>alert(1)</script></svg>', ''],
    ['<math><mi xlink:href="javascript:alert(1)">x</mi></math>', ''],
    ['<style>body{display:none}</style>text', 'text'],
    ['<div style="background:url(javascript:alert(1))" id="x" name="y">t</div>', '<div>t</div>'],
    ['<form action="/steal"><input name="a"><button>go</button></form>', 'go'],
    ['<!-- comment --><b>b</b>', '<b>b</b>'],
    ['<template><script>alert(1)</script></template>t', 't'],
    ['<object data="x"></object><embed src="y">e', 'e'],
    [
      '<a href="data:text/html;base64,PHNjcmlwdD4=">d</a>',
      '<a href="unsafe:data:text/html;base64,PHNjcmlwdD4=">d</a>',
    ],
    ['<img src="data:image/png;base64,iVBOR">', '<img src="data:image/png;base64,iVBOR">'],
    ['<custom-el onclick="x">inner</custom-el>', 'inner'],
    ['<p aria-label="ok" data-x="1" onmouseover="x">p</p>', '<p aria-label="ok">p</p>'],
    ['&lt;script&gt; stays text', '&lt;script&gt; stays text'],
  ])('%s', (input, expected) => {
    expect(sanitizeHtml(input)).toBe(expected);
  });

  it('settles mutation-XSS attempts (re-parsed until stable)', () => {
    // Classic mXSS shapes: the result must stay inert after another parse.
    for (const input of [
      '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
      '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">',
      '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
      '<a><table><a href="x">bad nesting</a></table></a>',
    ]) {
      const out = sanitizeHtml(input);
      expect(out, input).not.toMatch(/onerror|<script|<style|<svg|<math/i);
      expect(sanitizeHtml(out)).toBe(out);
    }
  });

  it('checks srcset candidates and plain URLs', () => {
    expect(sanitizeHtml('<img srcset="a.png 1x, javascript:x 2x">')).toBe(
      '<img srcset="a.png 1x, unsafe:javascript:x 2x">',
    );
    expect(sanitizeSrcset('a.png 1x,b.png 2x')).toBe('a.png 1x, b.png 2x');
    expect(sanitizeUrlValue('mailto:a@b.c')).toBe('mailto:a@b.c');
    expect(sanitizeUrlValue('vbscript:x')).toBe('unsafe:vbscript:x');
  });
});

describe('DomSanitizer', () => {
  it('creates values trusted for exactly one context', () => {
    const sanitizer = new DomSanitizer();
    const html = sanitizer.bypassSecurityTrustHtml('<b onclick="x">trusted</b>');
    expect(unwrapSafeValue(html, 'html')).toBe('<b onclick="x">trusted</b>');
    expect(String(html)).toBe('<b onclick="x">trusted</b>');
    expect(() => unwrapSafeValue(html, 'resourceUrl')).toThrow(
      /LIPI-R302: A value trusted for the 'html' context was used in the 'resourceUrl' context/,
    );
    expect(unwrapSafeValue('plain', 'html')).toBeNull();
    expect(unwrapSafeValue(sanitizer.bypassSecurityTrustUrl('javascript:ok'), 'url')).toBe(
      'javascript:ok',
    );
    expect(unwrapSafeValue(sanitizer.bypassSecurityTrustResourceUrl('/embed'), 'resourceUrl')).toBe(
      '/embed',
    );
    expect(Object.isFrozen(html)).toBe(true);
  });
});

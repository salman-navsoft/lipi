import { describe, expect, it } from 'vitest';
import { scopeCss } from './index.js';

const scope = (css: string): string => scopeCss(css, 'c', 'h').replace(/\s+/g, ' ').trim();

describe('scopeCss', () => {
  it.each([
    ['p { color: red }', 'p[c]{ color: red }'],
    ['.a > p:hover::before { x: y }', '.a[c] > p[c]:hover::before{ x: y }'],
    ['a + b ~ c d { }', 'a[c] + b[c] ~ c[c] d[c]{ }'],
    ['h1, h2 { }', 'h1[c], h2[c]{ }'],
    [':hover { }', '[c]:hover{ }'],
    ['* { }', '*[c]{ }'],
    ['[title="a, b"] { }', '[title="a, b"][c]{ }'],
    ['li:not(.x, .y) { }', 'li[c]:not(.x, .y){ }'],
    [':host { display: block }', '[h]{ display: block }'],
    [':host(.active) p { }', '.active[h] p[c]{ }'],
    [':host:hover { }', '[h]:hover{ }'],
    [':host-context(.dark) p { }', '.dark[h] p[c], .dark [h] p[c]{ }'],
    [':host-context(body.rtl):hover { }', 'body.rtl[h]:hover, body.rtl [h]:hover{ }'],
    // An unquoted url() is one token: its `}` or `)` don't end the rule.
    ['p{background:url(x}.png)} body{color:red}', 'p[c]{background:url(x}.png)}body[c]{color:red}'],
    ['p{background:url(a\\)b.png)} q{}', 'p[c]{background:url(a\\)b.png)}q[c]{}'],
    ['p{background:url( "x}.png" )} q{}', 'p[c]{background:url( "x}.png" )}q[c]{}'],
    ['.a\\}b { }', '.a\\}b[c]{ }'],
  ])('%s', (input, output) => {
    expect(scope(input)).toBe(output);
  });

  it('recurses into @media/@supports and leaves @keyframes/@font-face alone', () => {
    expect(
      scope(
        '@media (min-width: 1px) { p { a: b } } @keyframes k { from { x: 1 } to { x: 2 } } @font-face { font-family: f }',
      ),
    ).toBe(
      '@media (min-width: 1px){p[c]{ a: b } }@keyframes k{ from { x: 1 } to { x: 2 } }@font-face{ font-family: f }',
    );
    expect(scope('@supports (display: grid) { .g { } }')).toBe(
      '@supports (display: grid){.g[c]{ } }',
    );
  });

  it('keeps @import/@charset statements and removes comments', () => {
    expect(scope('@charset "utf-8"; /* c */ p { content: "/* not a comment */" }')).toBe(
      '@charset "utf-8";p[c]{ content: "/* not a comment */" }',
    );
  });
});

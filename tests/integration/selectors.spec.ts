/**
 * The compiler has its own copy of the selector parser (ADR-003 forbids it
 * importing @lipi-js/core). Both must accept, reject and match identically.
 */
import { describe, expect, it } from 'vitest';
import * as analysis from '../../packages/compiler-analysis/src/selector.ts';
import * as core from '../../packages/core/src/selector.ts';

const CORPUS = [
  'app-home',
  'button[app-btn][type=submit].primary',
  '[appTooltip]',
  '.card',
  'input:not([type=checkbox]):not(.x)',
  ' App-A , [b] ',
  "BUTTON[x='1'][y].c:not(.d)",
  '*:not(.x)',
  'a,b',
  'li[app-todo-item]',
  '',
  '   ',
  'div span',
  'div > span',
  'a + b',
  'a,',
  '[x',
  '[x="y]',
  '[x~=y]',
  'a:hover',
  'a:not(b:not(c))',
  ':not()',
  '*',
  '1abc',
  '.',
  'a#id',
];

function run<T>(fn: () => T): { ok: true; value: T } | { ok: false; reason: string } {
  try {
    return { ok: true, value: fn() };
  } catch (error) {
    return { ok: false, reason: (error as Error).message.replace(/^LIPI-\w+: /, '') };
  }
}

describe('core and compiler selector parsers agree', () => {
  it.each(CORPUS)('%j', (selector) => {
    const a = run(() => analysis.stringifySelector(analysis.parseSelector(selector)));
    const c = run(() => core.stringifySelector(core.parseSelector(selector)));
    expect(a).toEqual(c);
  });

  it('match the same elements', () => {
    const element = {
      tagName: 'button',
      attributes: { 'app-btn': '', type: 'submit' },
      classes: ['primary'],
    };
    for (const selector of [
      'button[app-btn]',
      '[type=reset]',
      'button:not(.primary)',
      '.primary',
    ]) {
      expect(analysis.matchesSelector(analysis.parseSelector(selector), element)).toBe(
        core.matchesSelector(core.parseSelector(selector), element),
      );
    }
  });
});

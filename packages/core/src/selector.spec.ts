import { describe, expect, it } from 'vitest';
import {
  matchesSelector,
  parseSelector,
  SelectorError,
  stringifySelector,
  type ElementDescription,
} from './selector.js';

function el(
  tagName: string,
  attributes: Record<string, string> = {},
  classes: string[] = [],
): ElementDescription {
  return { tagName, attributes, classes };
}

describe('parseSelector', () => {
  it('parses an element selector', () => {
    expect(parseSelector('app-home')).toEqual([
      { element: 'app-home', attributes: [], classes: [], not: [] },
    ]);
  });

  it('parses attributes, values and classes', () => {
    expect(parseSelector('button[app-btn][type=submit][data-x="a b"].primary.big')).toEqual([
      {
        element: 'button',
        attributes: [
          { name: 'app-btn', value: null },
          { name: 'type', value: 'submit' },
          { name: 'data-x', value: 'a b' },
        ],
        classes: ['primary', 'big'],
        not: [],
      },
    ]);
  });

  it('parses attribute-only, class-only and :not selectors', () => {
    expect(parseSelector('[appTooltip]')[0]?.attributes).toEqual([
      { name: 'apptooltip', value: null },
    ]);
    expect(parseSelector('.card')[0]?.classes).toEqual(['card']);
    expect(parseSelector('input:not([type=checkbox]):not(.x)')[0]?.not).toEqual([
      { element: null, attributes: [{ name: 'type', value: 'checkbox' }], classes: [] },
      { element: null, attributes: [], classes: ['x'] },
    ]);
  });

  it('parses selector lists and normalizes element case', () => {
    const list = parseSelector(' App-A , [b] ');
    expect(list.map((s) => s.element)).toEqual(['app-a', null]);
  });

  it.each([
    ['', 'selector is empty'],
    ['   ', 'selector is empty'],
    ['div span', 'combinators are not supported'],
    ['div > span', 'combinators are not supported'],
    ['a + b', 'combinators are not supported'],
    ['a,', 'expected a selector'],
    ['[x', "expected ']'"],
    ['[x="y]', 'unterminated attribute value'],
    ['[x~=y]', 'unsupported attribute operator'],
    ['a:hover', 'only the :not() pseudo-class'],
    ['a:not(b:not(c))', 'cannot be nested'],
    [':not()', 'requires a selector'],
    ['*', "'*' alone matches everything"],
    ['1abc', 'expected a selector'],
    ['.', 'expected a class name'],
    ['a#id', "unexpected character '#'"],
  ])('rejects %j (%s)', (selector, message) => {
    expect(() => parseSelector(selector)).toThrow(SelectorError);
    expect(() => parseSelector(selector)).toThrow(message);
  });

  it('reports the position of the error', () => {
    try {
      parseSelector('app-x [y');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(SelectorError);
      expect((error as SelectorError).position).toBe(6);
      expect((error as Error).message).toMatch(/^LIPI-C002/);
    }
  });
});

describe('matchesSelector', () => {
  it('matches by element (case-insensitively)', () => {
    const sel = parseSelector('app-card');
    expect(matchesSelector(sel, el('APP-CARD'))).toBe(true);
    expect(matchesSelector(sel, el('div'))).toBe(false);
  });

  it('matches attribute presence and values', () => {
    const sel = parseSelector('button[app-btn][type=submit]');
    expect(matchesSelector(sel, el('button', { 'app-btn': '', type: 'submit' }))).toBe(true);
    expect(matchesSelector(sel, el('button', { 'app-btn': '', type: 'reset' }))).toBe(false);
    expect(matchesSelector(sel, el('button', { type: 'submit' }))).toBe(false);
    expect(matchesSelector(sel, el('a', { 'app-btn': '', type: 'submit' }))).toBe(false);
  });

  it('matches classes', () => {
    const sel = parseSelector('.a.b');
    expect(matchesSelector(sel, el('div', {}, ['b', 'a', 'c']))).toBe(true);
    expect(matchesSelector(sel, el('div', {}, ['a']))).toBe(false);
  });

  it('applies :not exclusions', () => {
    const sel = parseSelector('input:not([type=checkbox])');
    expect(matchesSelector(sel, el('input', { type: 'text' }))).toBe(true);
    expect(matchesSelector(sel, el('input', { type: 'checkbox' }))).toBe(false);
  });

  it('matches if any selector in a list matches', () => {
    const sel = parseSelector('app-a, [app-a]');
    expect(matchesSelector(sel, el('div', { 'app-a': '' }))).toBe(true);
    expect(matchesSelector(sel, el('app-a'))).toBe(true);
    expect(matchesSelector(sel, el('div'))).toBe(false);
  });
});

describe('stringifySelector', () => {
  it('produces a canonical form', () => {
    expect(stringifySelector(parseSelector("BUTTON[x='1'][y].c:not(.d)"))).toBe(
      'button[x="1"][y].c:not(.d)',
    );
    expect(stringifySelector(parseSelector('*:not(.x)'))).toBe('*:not(.x)');
    expect(stringifySelector(parseSelector('a,b'))).toBe('a, b');
  });
});

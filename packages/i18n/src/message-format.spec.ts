import { describe, expect, it } from 'vitest';
import { formatMessage, MessageSyntaxError, parseMessage } from './message-format.js';

const fmt = (message: string, params: Record<string, unknown> = {}, locale = 'en') =>
  formatMessage(parseMessage(message), locale, params);

describe('message format', () => {
  it('interpolates parameters', () => {
    expect(fmt('Hello, {name}!', { name: 'Ada' })).toBe('Hello, Ada!');
    expect(fmt('{missing}|{zero}', { zero: 0 })).toBe('|0');
  });

  it('chooses plural forms by locale, exact matches first, with # as the number', () => {
    const msg = '{n, plural, =0 {no items} one {# item} other {# items}}';
    expect([0, 1, 2, 1000].map((n) => fmt(msg, { n }))).toEqual([
      'no items',
      '1 item',
      '2 items',
      '1,000 items',
    ]);
    const ru = '{n, plural, one {# файл} few {# файла} many {# файлов} other {# файла}}';
    expect([1, 3, 5, 21].map((n) => fmt(ru, { n }, 'ru'))).toEqual([
      '1 файл',
      '3 файла',
      '5 файлов',
      '21 файл',
    ]);
    const hi = '{n, plural, one {# किताब} other {# किताबें}}';
    expect([1, 2].map((n) => fmt(hi, { n }, 'hi'))).toEqual(['1 किताब', '2 किताबें']);
    expect(fmt('{n, plural, other {# items}}', { n: 1234.5 }, 'de')).toBe('1.234,5 items');
  });

  it('supports ordinals, select (nested in plural), numbers and dates', () => {
    const ord = '{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}';
    expect([1, 2, 3, 4, 11, 22].map((n) => fmt(ord, { n }))).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '22nd',
    ]);
    const msg =
      '{g, select, female {She has} male {He has} other {They have}} {n, plural, one {# cat} other {# cats}}';
    expect(fmt(msg, { g: 'female', n: 1 })).toBe('She has 1 cat');
    expect(fmt(msg, { g: 'x', n: 2 })).toBe('They have 2 cats');
    expect(fmt('{n, plural, other {{g, select, a {# A} other {# O}}}}', { n: 3, g: 'a' })).toBe(
      '3 A',
    );
    expect(
      fmt('{p, number, percent} / {x, number, integer} / {y, number}', {
        p: 0.25,
        x: 2.7,
        y: 1500,
      }),
    ).toBe('25% / 3 / 1,500');
    expect(fmt('{d, date, short}', { d: new Date(Date.UTC(2026, 11, 10, 12)) }, 'en-US')).toBe(
      '12/10/26',
    );
  });

  it('handles apostrophes and quoting', () => {
    expect(fmt("It''s {name}''s", { name: 'Ada' })).toBe("It's Ada's");
    expect(fmt("Use '{braces}' literally")).toBe('Use {braces} literally');
    expect(fmt("{n, plural, other {'#' is # }}", { n: 2 })).toBe('# is 2 ');
    expect(fmt("don't")).toBe("don't");
    expect(fmt("'{a''b}' and '{c}''s'")).toBe("{a'b} and {c}'s");
  });

  it('reports syntax errors with the position', () => {
    for (const bad of [
      '{',
      '{name',
      'a } b',
      '{n, plural, one {x}}',
      '{n, weird}',
      '{n, plural, other {x}',
      "'{x",
    ]) {
      expect(() => parseMessage(bad), bad).toThrow(MessageSyntaxError);
    }
    expect(() => parseMessage('{n, plural, one {x}}')).toThrow(
      /needs an 'other' option at position/,
    );
  });
});

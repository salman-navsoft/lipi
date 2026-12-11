import { describe, expect, it } from 'vitest';
import { createEnvironmentInjector, runInInjectionContext } from '@lipi-js/core';
import {
  CurrencyPipe,
  DatePipe,
  DecimalPipe,
  JsonPipe,
  KeyValuePipe,
  LOCALE_ID,
  LowerCasePipe,
  PercentPipe,
  SlicePipe,
  TitleCasePipe,
  UpperCasePipe,
} from './index.js';

const make = <T>(type: new () => T, locale?: string): T => {
  const injector = createEnvironmentInjector(
    locale ? [{ provide: LOCALE_ID, useValue: locale }] : [],
    null,
    { isRoot: true },
  );
  return runInInjectionContext(injector, () => new type());
};

describe('text pipes', () => {
  it('change case and treat empty values as null', () => {
    expect(make(UpperCasePipe).transform('ada')).toBe('ADA');
    expect(make(LowerCasePipe).transform('ADA')).toBe('ada');
    expect(make(TitleCasePipe).transform("hello wORLD o'neil")).toBe("Hello World O'neil");
    expect(make(UpperCasePipe).transform(null)).toBeNull();
    expect(make(TitleCasePipe).transform('')).toBeNull();
  });

  it('json, slice and keyvalue', () => {
    expect(make(JsonPipe).transform({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(make(SlicePipe).transform([1, 2, 3, 4], 1, 3)).toEqual([2, 3]);
    expect(make(SlicePipe).transform('abcdef', -2)).toBe('ef');
    expect(make(SlicePipe).transform(null, 1)).toBeNull();
    expect(make(KeyValuePipe).transform({ b: 2, a: 1 })).toEqual([
      { key: 'a', value: 1 },
      { key: 'b', value: 2 },
    ]);
    expect(
      make(KeyValuePipe).transform(
        new Map([
          [2, 'x'],
          [1, 'y'],
        ]),
      ),
    ).toEqual([
      { key: 1, value: 'y' },
      { key: 2, value: 'x' },
    ]);
  });
});

describe('number pipes', () => {
  it('format decimals with digitsInfo', () => {
    const p = make(DecimalPipe);
    expect(p.transform(3.14159)).toBe('3.142');
    expect(p.transform(3.14159, '1.0-2')).toBe('3.14');
    expect(p.transform(5, '3.2-2')).toBe('005.00');
    expect(p.transform(1234567.5, '1.0-0')).toBe('1,234,568');
    expect(p.transform('2.5')).toBe('2.5');
    expect(p.transform(null)).toBeNull();
    expect(() => p.transform('abc')).toThrow(/LIPI-P102/);
    expect(() => p.transform(1, 'x')).toThrow(/LIPI-P101/);
  });

  it('format percent and currency', () => {
    expect(make(PercentPipe).transform(0.256)).toBe('26%');
    expect(make(PercentPipe).transform(0.256, '1.1-1')).toBe('25.6%');
    const c = make(CurrencyPipe);
    expect(c.transform(9.5)).toBe('$9.50');
    expect(c.transform(9.5, 'EUR')).toBe('€9.50');
    expect(c.transform(9.5, 'EUR', 'code')).toMatch(/EUR\s9\.50/);
    expect(c.transform(1000, 'JPY')).toBe('¥1,000');
    // Angular's display names, and a custom symbol.
    expect(c.transform(9.5, 'CAD', 'symbol-narrow')).toBe('$9.50');
    expect(c.transform(9.5, 'CAD', 'C$')).toMatch(/^C\$\s?9\.50$/);
    expect(c.transform(-9.5, 'CAD', 'C$')).toMatch(/^-C\$\s?9\.50$/);
  });

  it('never show a negative zero', () => {
    expect(make(DecimalPipe).transform(-0.0001, '1.0-2')).toBe('0');
    expect(make(DecimalPipe).transform(-0)).toBe('0');
    expect(make(DecimalPipe).transform(-0.006, '1.0-2')).toBe('-0.01');
    expect(make(PercentPipe).transform(-0.001)).toBe('0%');
    expect(make(CurrencyPipe).transform(-0.001)).toBe('$0.00');
  });

  it('use LOCALE_ID or an explicit locale', () => {
    expect(make(DecimalPipe, 'de-DE').transform(1234.5, '1.1-1')).toBe('1.234,5');
    expect(make(DecimalPipe).transform(1234.5, '1.1-1', 'fr-FR')).toMatch(/1\s234,5/);
  });
});

describe('date pipe', () => {
  const when = Date.UTC(2026, 0, 5, 14, 7, 9);
  it('formats presets and patterns in a time zone', () => {
    const p = make(DatePipe);
    expect(p.transform(when, 'yyyy-MM-dd HH:mm:ss', 'UTC')).toBe('2026-01-05 14:07:09');
    expect(p.transform(when, "EEE, MMM d 'at' h:mm a", 'UTC')).toBe('Mon, Jan 5 at 2:07 PM');
    expect(p.transform(when, 'shortDate', 'UTC')).toBe('1/5/26');
    expect(p.transform(when, undefined, 'UTC')).toBe('Jan 5, 2026');
    expect(p.transform(new Date(when), 'yy/M/d', 'UTC')).toBe('26/1/5');
    expect(p.transform(null)).toBeNull();
    expect(() => p.transform('not a date')).toThrow(/LIPI-P103/);
  });

  it('reads date-only strings as local dates and numeric strings as timestamps', () => {
    const tz = process.env['TZ'];
    process.env['TZ'] = 'America/New_York'; // west of UTC: UTC midnight is the previous day
    try {
      const p = make(DatePipe);
      expect(p.transform('2024-03-15', 'yyyy-MM-dd')).toBe('2024-03-15');
      expect(p.transform('2024-03-15')).toBe('Mar 15, 2024');
      expect(p.transform('2024-03', 'yyyy-MM-dd')).toBe('2024-03-01');
      expect(p.transform(String(when), 'yyyy-MM-dd HH:mm', 'UTC')).toBe('2026-01-05 14:07');
    } finally {
      if (tz === undefined) delete process.env['TZ'];
      else process.env['TZ'] = tz;
    }
  });

  it("pads yyyy to four digits and reads '' as a quote", () => {
    const p = make(DatePipe);
    const year99 = new Date(Date.UTC(2000, 0, 5));
    year99.setUTCFullYear(99);
    expect(p.transform(year99, 'yyyy', 'UTC')).toBe('0099');
    expect(p.transform(when, "h 'o''clock'", 'UTC')).toBe("2 o'clock");
    expect(p.transform(when, "''h''", 'UTC')).toBe("'2'");
  });
});

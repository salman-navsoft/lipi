/**
 * Built-in pipes. Number and date formatting use the platform's `Intl` APIs
 * with the locale from `LOCALE_ID` (default 'en-US') unless one is passed.
 */
import { InjectionToken, Pipe, inject, type PipeTransform } from '@lipi-js/core';

/** A value's own string form, as `{{ value }}` would show it. */
function text(value: unknown): string {
  return String(value);
}

/** The locale used by formatting pipes. Provide it to change the default. */
export const LOCALE_ID = new InjectionToken<string>('LOCALE_ID', {
  providedIn: 'root',
  factory: () => 'en-US',
});

const isEmpty = (v: unknown): v is null | undefined | '' =>
  v === null || v === undefined || v === '';

/** Converts a value's string form to upper case; `null`, `undefined` and `''` give `null`. */
@Pipe({ name: 'uppercase' })
export class UpperCasePipe implements PipeTransform {
  transform(value: unknown): string | null {
    return isEmpty(value) ? null : text(value).toUpperCase();
  }
}

/** Converts a value's string form to lower case; `null`, `undefined` and `''` give `null`. */
@Pipe({ name: 'lowercase' })
export class LowerCasePipe implements PipeTransform {
  transform(value: unknown): string | null {
    return isEmpty(value) ? null : text(value).toLowerCase();
  }
}

/** Capitalizes the first letter of each word. */
@Pipe({ name: 'titlecase' })
export class TitleCasePipe implements PipeTransform {
  transform(value: unknown): string | null {
    if (isEmpty(value)) return null;
    return text(value).replace(
      /\p{L}[\p{L}'’]*/gu,
      (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(),
    );
  }
}

/** JSON of a value (impure: shows in-place mutations). */
@Pipe({ name: 'json', pure: false })
export class JsonPipe implements PipeTransform {
  transform(value: unknown): string {
    // JSON.stringify returns undefined for undefined, functions and symbols.
    const json: unknown = JSON.stringify(value, null, 2);
    return typeof json === 'string' ? json : 'undefined';
  }
}

/** `items | slice:1:3` for arrays and strings (impure, like Array.prototype.slice on a live array). */
@Pipe({ name: 'slice', pure: false })
export class SlicePipe implements PipeTransform {
  transform<T>(
    value: readonly T[] | string | null | undefined,
    start: number,
    end?: number,
  ): readonly T[] | string | null {
    if (value === null || value === undefined) return null;
    return value.slice(start, end);
  }
}

/** One `{ key, value }` entry produced by `KeyValuePipe`. */
export interface KeyValue<K, V> {
  key: K;
  value: V;
}

function defaultCompare(a: KeyValue<unknown, unknown>, b: KeyValue<unknown, unknown>): number {
  const x = a.key;
  const y = b.key;
  if (typeof x === 'number' && typeof y === 'number') return x - y;
  return String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
}

/** Object or Map entries as `{ key, value }` pairs, sorted by key. */
@Pipe({ name: 'keyvalue', pure: false })
export class KeyValuePipe implements PipeTransform {
  transform(
    value: Record<string, unknown> | ReadonlyMap<unknown, unknown> | null | undefined,
    compare: (
      a: KeyValue<unknown, unknown>,
      b: KeyValue<unknown, unknown>,
    ) => number = defaultCompare,
  ): KeyValue<unknown, unknown>[] | null {
    if (value === null || value === undefined) return null;
    const entries: [unknown, unknown][] =
      value instanceof Map
        ? [...(value as ReadonlyMap<unknown, unknown>).entries()]
        : Object.entries(value);
    return entries.map(([key, v]) => ({ key, value: v })).sort(compare);
  }
}

/** Parses Angular-style digit info `minInt.minFrac-maxFrac`, e.g. '1.0-2'. */
function digitOptions(
  digitsInfo: string | undefined,
  defaults: [number, number, number],
): Intl.NumberFormatOptions {
  let [minInt, minFrac, maxFrac] = defaults;
  if (digitsInfo !== undefined) {
    const m = /^(\d+)?\.((\d+))?(-(\d+))?$/.exec(digitsInfo);
    if (m === null)
      throw new Error(
        `LIPI-P101: Invalid digitsInfo '${digitsInfo}'. Expected '{minInt}.{minFrac}-{maxFrac}', e.g. '1.0-2'.`,
      );
    if (m[1] !== undefined) minInt = Number(m[1]);
    if (m[3] !== undefined) minFrac = Number(m[3]);
    if (m[5] !== undefined) maxFrac = Number(m[5]);
    if (maxFrac < minFrac) maxFrac = minFrac;
  }
  return {
    minimumIntegerDigits: minInt,
    minimumFractionDigits: minFrac,
    maximumFractionDigits: maxFrac,
  };
}

function toNumber(value: unknown, pipe: string): number | null {
  if (isEmpty(value)) return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (Number.isNaN(n))
    throw new Error(`LIPI-P102: ${pipe} pipe: '${text(value)}' is not a number.`);
  return n;
}

/**
 * Formats `n`, without the minus sign of a negative value that rounds to
 * zero (`-0.0001 | number:'1.0-2'` is `0`, as in Angular), optionally with
 * `symbol` in place of the currency.
 */
function formatNumber(format: Intl.NumberFormat, n: number, symbol?: string): string {
  const options = format.resolvedOptions();
  const scale = options.style === 'percent' ? 100 : 1;
  const zero = Number((Math.abs(n) * scale).toFixed(options.maximumFractionDigits ?? 0)) === 0;
  return format
    .formatToParts(n)
    .filter((p) => !(zero && p.type === 'minusSign'))
    .map((p) => (symbol !== undefined && p.type === 'currency' ? symbol : p.value))
    .join('');
}

/** `{{ 3.14159 | number:'1.0-2' }}` → 3.14 */
@Pipe({ name: 'number' })
export class DecimalPipe implements PipeTransform {
  private readonly locale = inject(LOCALE_ID);
  transform(value: unknown, digitsInfo?: string, locale?: string): string | null {
    const n = toNumber(value, 'number');
    return n === null
      ? null
      : formatNumber(
          new Intl.NumberFormat(locale ?? this.locale, digitOptions(digitsInfo, [1, 0, 3])),
          n,
        );
  }
}

/** `{{ 0.256 | percent:'1.0-1' }}` → 25.6% */
@Pipe({ name: 'percent' })
export class PercentPipe implements PipeTransform {
  private readonly locale = inject(LOCALE_ID);
  transform(value: unknown, digitsInfo?: string, locale?: string): string | null {
    const n = toNumber(value, 'percent');
    return n === null
      ? null
      : formatNumber(
          new Intl.NumberFormat(locale ?? this.locale, {
            style: 'percent',
            ...digitOptions(digitsInfo, [1, 0, 0]),
          }),
          n,
        );
  }
}

const CURRENCY_DISPLAYS: Readonly<Record<string, Intl.NumberFormatOptions['currencyDisplay']>> = {
  symbol: 'symbol',
  narrowSymbol: 'narrowSymbol',
  'symbol-narrow': 'narrowSymbol', // Angular's name
  code: 'code',
  name: 'name',
};

/**
 * `{{ 9.5 | currency:'EUR' }}` → €9.50. Display: `'symbol'` (default),
 * `'narrowSymbol'` (or Angular's `'symbol-narrow'`), `'code'`, `'name'`, or
 * any other string, used as the symbol (`currency:'CAD':'C$'`).
 */
@Pipe({ name: 'currency' })
export class CurrencyPipe implements PipeTransform {
  private readonly locale = inject(LOCALE_ID);
  transform(
    value: unknown,
    currencyCode = 'USD',
    display = 'symbol',
    digitsInfo?: string,
    locale?: string,
  ): string | null {
    const n = toNumber(value, 'currency');
    if (n === null) return null;
    const digits = digitsInfo === undefined ? {} : digitOptions(digitsInfo, [1, 2, 2]);
    const known = CURRENCY_DISPLAYS[display];
    const format = new Intl.NumberFormat(locale ?? this.locale, {
      style: 'currency',
      currency: currencyCode,
      currencyDisplay: known ?? 'code',
      ...digits,
    });
    return formatNumber(format, n, known === undefined ? display : undefined);
  }
}

const DATE_PRESETS: Readonly<Record<string, Intl.DateTimeFormatOptions>> = {
  short: { dateStyle: 'short', timeStyle: 'short' },
  medium: { dateStyle: 'medium', timeStyle: 'medium' },
  long: { dateStyle: 'long', timeStyle: 'long' },
  full: { dateStyle: 'full', timeStyle: 'long' },
  shortDate: { dateStyle: 'short' },
  mediumDate: { dateStyle: 'medium' },
  longDate: { dateStyle: 'long' },
  fullDate: { dateStyle: 'full' },
  shortTime: { timeStyle: 'short' },
  mediumTime: { timeStyle: 'medium' },
  longTime: { timeStyle: 'long' },
};

/** `yyyy`, `yyyy-MM` or `yyyy-MM-dd`: a calendar date, in local time (as in Angular). */
const DATE_ONLY = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/;

function toDate(value: unknown): Date | null {
  if (isEmpty(value)) return null;
  let date: Date;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'string' && DATE_ONLY.test(value.trim())) {
    // `new Date('2024-03-15')` is UTC midnight: the previous day west of UTC.
    const [, y, m, d] = DATE_ONLY.exec(value.trim()) as RegExpExecArray;
    date = new Date(2000, Number(m ?? 1) - 1, Number(d ?? 1));
    date.setFullYear(Number(y));
  } else if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) {
    date = new Date(Number(value)); // a timestamp in a string
  } else {
    date = new Date(value as string | number);
  }
  if (Number.isNaN(date.getTime()))
    throw new Error(
      `LIPI-P103: date pipe: '${text(value)}' is not a valid date. Pass a Date, a timestamp or an ISO 8601 string.`,
    );
  return date;
}

/**
 * Formats with a custom pattern. Tokens: yyyy yy MMMM MMM MM M dd d EEEE EEE
 * HH H hh h mm ss a; text in single quotes is literal, and `''` is a quote.
 */
function formatPattern(
  date: Date,
  pattern: string,
  locale: string,
  timeZone: string | undefined,
): string {
  const part = (options: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat(locale, { ...options, ...(timeZone ? { timeZone } : {}) }).format(date);
  const parts = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
  const hour = get('hour');
  const tokens: Record<string, () => string> = {
    yyyy: () => pad(get('year'), 4),
    yy: () => pad(get('year') % 100),
    MMMM: () => part({ month: 'long' }),
    MMM: () => part({ month: 'short' }),
    MM: () => pad(get('month')),
    M: () => String(get('month')),
    dd: () => pad(get('day')),
    d: () => String(get('day')),
    EEEE: () => part({ weekday: 'long' }),
    EEE: () => part({ weekday: 'short' }),
    HH: () => pad(hour),
    H: () => String(hour),
    hh: () => pad(hour % 12 || 12),
    h: () => String(hour % 12 || 12),
    mm: () => pad(get('minute')),
    ss: () => pad(get('second')),
    a: () => (hour < 12 ? 'AM' : 'PM'),
  };
  return pattern.replace(
    /''|'((?:[^']|'')*)'|yyyy|yy|MMMM|MMM|MM|M|dd|d|EEEE|EEE|HH|H|hh|h|mm|ss|a/g,
    (m, literal?: string) => {
      if (m === "''") return "'";
      if (literal !== undefined) return literal.replace(/''/g, "'");
      return (tokens[m] as () => string)();
    },
  );
}

/**
 * `{{ when | date }}` (mediumDate), `date:'short'`, `date:'yyyy-MM-dd HH:mm'`,
 * optional time zone (e.g. 'UTC') and locale.
 */
@Pipe({ name: 'date' })
export class DatePipe implements PipeTransform {
  private readonly locale = inject(LOCALE_ID);
  transform(
    value: unknown,
    format = 'mediumDate',
    timeZone?: string,
    locale?: string,
  ): string | null {
    const date = toDate(value);
    if (date === null) return null;
    const loc = locale ?? this.locale;
    const preset = DATE_PRESETS[format];
    if (preset)
      return new Intl.DateTimeFormat(loc, { ...preset, ...(timeZone ? { timeZone } : {}) }).format(
        date,
      );
    return formatPattern(date, format, loc, timeZone);
  }
}

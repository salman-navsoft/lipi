/**
 * A subset of ICU MessageFormat:
 *
 * - `{name}` — a parameter;
 * - `{count, plural, =0 {none} one {# item} other {# items}}` — plural
 *   categories from `Intl.PluralRules` (exact `=N` matches first; `#` is the
 *   number);
 * - `{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}`;
 * - `{gender, select, female {…} male {…} other {…}}`;
 * - `{n, number}`, `{n, number, percent | integer}`,
 *   `{d, date, short | medium | long | full}`;
 * - `''` is a literal apostrophe; `'{…}'` quotes literal text.
 *
 * `other` is required in plural, selectordinal and select.
 */

export type MessagePart =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'arg'; readonly name: string }
  | { readonly kind: 'pound' }
  | {
      readonly kind: 'number' | 'date';
      readonly name: string;
      readonly style: string | null;
    }
  | {
      readonly kind: 'plural' | 'selectordinal' | 'select';
      readonly name: string;
      readonly options: ReadonlyMap<string, readonly MessagePart[]>;
    };

/** Thrown by `parseMessage()` for a malformed message; the message includes the position. */
export class MessageSyntaxError extends Error {
  override readonly name = 'MessageSyntaxError';
}

/** Parses a message; throws MessageSyntaxError with the position. */
export function parseMessage(source: string): MessagePart[] {
  let i = 0;
  const fail = (message: string): never => {
    throw new MessageSyntaxError(`${message} at position ${String(i)} in "${source}"`);
  };
  const skipSpace = (): void => {
    while (i < source.length && /\s/.test(source[i] as string)) i++;
  };
  const word = (): string => {
    skipSpace();
    const m = /^[^\s{},]+/.exec(source.slice(i));
    if (m === null) return fail('Expected a name');
    i += m[0].length;
    return m[0];
  };
  const expect = (ch: string): void => {
    skipSpace();
    if (source[i] !== ch) fail(`Expected '${ch}'`);
    i++;
  };

  const parseParts = (inPlural: boolean, nested: boolean): MessagePart[] => {
    const parts: MessagePart[] = [];
    let text = '';
    const flush = (): void => {
      if (text !== '') parts.push({ kind: 'text', value: text });
      text = '';
    };
    while (i < source.length) {
      const ch = source[i] as string;
      if (ch === "'") {
        const next = source[i + 1];
        if (next === "'") {
          text += "'";
          i += 2;
          continue;
        }
        if (next === '{' || next === '}' || (inPlural && next === '#')) {
          // Quoted text up to the next single quote; `''` inside it is a quote.
          let j = i + 1;
          for (;;) {
            const end = source.indexOf("'", j);
            if (end === -1) fail('Unterminated quote');
            text += source.slice(j, end);
            if (source[end + 1] === "'") {
              text += "'";
              j = end + 2;
              continue;
            }
            i = end + 1;
            break;
          }
          continue;
        }
        text += ch;
        i++;
        continue;
      }
      if (ch === '}') {
        if (!nested) fail("Unexpected '}'");
        break;
      }
      if (ch === '#' && inPlural) {
        flush();
        parts.push({ kind: 'pound' });
        i++;
        continue;
      }
      if (ch === '{') {
        flush();
        i++;
        parts.push(parseArgument(inPlural));
        continue;
      }
      text += ch;
      i++;
    }
    flush();
    return parts;
  };

  /** `inPlural`: inside a plural option, where `#` (also in a nested select) is the number. */
  const parseArgument = (inPlural: boolean): MessagePart => {
    const name = word();
    skipSpace();
    if (source[i] === '}') {
      i++;
      return { kind: 'arg', name };
    }
    expect(',');
    const type = word();
    if (type === 'number' || type === 'date') {
      skipSpace();
      let style: string | null = null;
      if (source[i] === ',') {
        i++;
        style = word();
      }
      expect('}');
      return { kind: type, name, style };
    }
    if (type !== 'plural' && type !== 'select' && type !== 'selectordinal') {
      return fail(`Unknown argument type '${type}'`);
    }
    expect(',');
    const options = new Map<string, MessagePart[]>();
    for (;;) {
      skipSpace();
      if (source[i] === '}') {
        i++;
        break;
      }
      if (i >= source.length) fail(`Unterminated {${name}, ${type}, …}`);
      const selector = word();
      expect('{');
      options.set(selector, parseParts(type === 'select' ? inPlural : true, true));
      expect('}');
    }
    if (!options.has('other')) fail(`{${name}, ${type}} needs an 'other' option`);
    return { kind: type, name, options };
  };

  const parts = parseParts(false, false);
  if (i < source.length) fail("Unexpected '}'");
  return parts;
}

/** A parameter as text: '' for null/undefined; objects use their own toString(). */
function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint')
    return String(value);
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- like {{ obj }} in templates
  return String(value);
}

/** Formats parsed parts for `locale` with `params`. */
export function formatMessage(
  parts: readonly MessagePart[],
  locale: string,
  params: Readonly<Record<string, unknown>>,
  pound: number | null = null,
): string {
  let out = '';
  for (const part of parts) {
    switch (part.kind) {
      case 'text':
        out += part.value;
        break;
      case 'arg': {
        const v = params[part.name];
        out += text(v);
        break;
      }
      case 'pound':
        out += pound === null ? '#' : new Intl.NumberFormat(locale).format(pound);
        break;
      case 'number': {
        const n = Number(params[part.name]);
        const options: Intl.NumberFormatOptions =
          part.style === 'percent'
            ? { style: 'percent' }
            : part.style === 'integer'
              ? { maximumFractionDigits: 0 }
              : {};
        out += new Intl.NumberFormat(locale, options).format(n);
        break;
      }
      case 'date': {
        const v = params[part.name];
        const date = v instanceof Date ? v : new Date(v as string | number);
        const style = (part.style ?? 'medium') as 'short' | 'medium' | 'long' | 'full';
        out += new Intl.DateTimeFormat(locale, { dateStyle: style }).format(date);
        break;
      }
      case 'plural':
      case 'selectordinal': {
        const n = Number(params[part.name]);
        const exact = part.options.get(`=${String(n)}`);
        const category = new Intl.PluralRules(locale, {
          type: part.kind === 'selectordinal' ? 'ordinal' : 'cardinal',
        }).select(n);
        const chosen = exact ?? part.options.get(category) ?? part.options.get('other') ?? [];
        out += formatMessage(chosen, locale, params, n);
        break;
      }
      case 'select': {
        const value = params[part.name];
        const key = value === null || value === undefined ? 'other' : text(value);
        const chosen = part.options.get(key) ?? part.options.get('other') ?? [];
        out += formatMessage(chosen, locale, params, pound);
        break;
      }
    }
  }
  return out;
}

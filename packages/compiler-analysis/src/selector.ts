/**
 * Component selectors (compiler copy). Must accept exactly what @lipi-js/core
 * accepts; tests/integration/selectors.spec.ts checks both agree (ADR-003
 * forbids importing @lipi-js/core here).
 *
 * Supported: element (`app-card`), universal (`*`), attribute (`[x]`,
 * `[x=value]`, `[x="value"]`), class (`.primary`), `:not(<compound>)`, and
 * comma-separated lists. Combinators (descendant, `>`, `+`, `~`) and other
 * pseudo-classes are rejected, because a selector must describe a single
 * element.
 */

/** One `[name]` or `[name=value]` condition. `value` is `null` for "present". */
export interface AttributeCondition {
  readonly name: string;
  readonly value: string | null;
}

/** Conditions on a single element, without negations. */
export interface SimpleSelector {
  /** Lower-case element name, or `null` for "any element". */
  readonly element: string | null;
  readonly attributes: readonly AttributeCondition[];
  readonly classes: readonly string[];
}

/** A compound selector: positive conditions plus `:not(...)` exclusions. */
export interface CssSelector extends SimpleSelector {
  readonly not: readonly SimpleSelector[];
}

/** The element facts a selector is matched against. */
export interface ElementDescription {
  readonly tagName: string;
  /** Attribute names (lower-case) to values. Class names are taken from `classes`. */
  readonly attributes: Readonly<Record<string, string>>;
  readonly classes: readonly string[];
}

/** Thrown for malformed selectors. */
export class SelectorError extends Error {
  readonly selector: string;
  readonly position: number;

  constructor(selector: string, position: number, reason: string) {
    super(`LIPI-2015: Invalid selector '${selector}' at position ${position}: ${reason}`);
    this.name = 'SelectorError';
    this.selector = selector;
    this.position = position;
  }
}

const NAME_START = /[A-Za-z_]/;
const NAME_CHAR = /[A-Za-z0-9_-]/;
/** Attribute names may also contain `:`, `.`, `@` (e.g. namespaced or framework attributes). */
const ATTR_NAME_CHAR = /[A-Za-z0-9_:.@-]/;

class Scanner {
  pos = 0;
  readonly source: string;

  constructor(source: string) {
    this.source = source;
  }

  peek(): string {
    return this.source[this.pos] ?? '';
  }

  done(): boolean {
    return this.pos >= this.source.length;
  }

  fail(reason: string): never {
    throw new SelectorError(this.source, this.pos, reason);
  }

  skipSpaces(): void {
    while (this.peek() === ' ' || this.peek() === '\t' || this.peek() === '\n') this.pos++;
  }

  expect(ch: string): void {
    if (this.peek() !== ch) this.fail(`expected '${ch}'`);
    this.pos++;
  }

  name(chars: RegExp, what: string): string {
    const start = this.pos;
    if (!NAME_START.test(this.peek())) this.fail(`expected ${what}`);
    while (!this.done() && chars.test(this.peek())) this.pos++;
    return this.source.slice(start, this.pos);
  }
}

function parseAttribute(s: Scanner): AttributeCondition {
  s.expect('[');
  s.skipSpaces();
  const name = s.name(ATTR_NAME_CHAR, 'an attribute name').toLowerCase();
  s.skipSpaces();
  let value: string | null = null;
  if (s.peek() === '=') {
    s.pos++;
    s.skipSpaces();
    const quote = s.peek();
    if (quote === '"' || quote === "'") {
      s.pos++;
      const start = s.pos;
      while (!s.done() && s.peek() !== quote) s.pos++;
      if (s.done()) s.fail('unterminated attribute value');
      value = s.source.slice(start, s.pos);
      s.pos++;
    } else {
      const start = s.pos;
      while (!s.done() && /[^\s\]"'=]/.test(s.peek())) s.pos++;
      if (s.pos === start) s.fail('expected an attribute value');
      value = s.source.slice(start, s.pos);
    }
    s.skipSpaces();
  } else if (s.done()) {
    s.fail("expected ']'");
  } else if (s.peek() !== ']') {
    s.fail(
      `unsupported attribute operator '${s.peek()}' (only [name] and [name=value] are supported)`,
    );
  }
  s.expect(']');
  return { name, value };
}

/** Parses element/attribute/class conditions; stops at `:`, `,`, `)` or whitespace. */
function parseSimple(s: Scanner, allowNot: boolean): CssSelector {
  let element: string | null = null;
  const attributes: AttributeCondition[] = [];
  const classes: string[] = [];
  const not: SimpleSelector[] = [];
  const start = s.pos;

  if (s.peek() === '*') {
    s.pos++;
  } else if (NAME_START.test(s.peek())) {
    element = s.name(NAME_CHAR, 'an element name').toLowerCase();
  }

  for (;;) {
    const ch = s.peek();
    if (ch === '[') {
      attributes.push(parseAttribute(s));
    } else if (ch === '.') {
      s.pos++;
      classes.push(s.name(NAME_CHAR, 'a class name'));
    } else if (ch === ':') {
      if (!s.source.startsWith(':not(', s.pos)) s.fail('only the :not() pseudo-class is supported');
      if (!allowNot) s.fail(':not() cannot be nested');
      s.pos += ':not('.length;
      s.skipSpaces();
      if (s.peek() === ')') s.fail(':not() requires a selector');
      const inner = parseSimple(s, false);
      not.push({ element: inner.element, attributes: inner.attributes, classes: inner.classes });
      s.skipSpaces();
      s.expect(')');
    } else {
      break;
    }
  }

  if (s.pos === start) s.fail('expected a selector');
  return { element, attributes, classes, not };
}

/** Parses a selector list. Throws {@link SelectorError} on invalid input. */
export function parseSelector(selector: string): CssSelector[] {
  const s = new Scanner(selector);
  const result: CssSelector[] = [];
  s.skipSpaces();
  if (s.done()) s.fail('selector is empty');

  for (;;) {
    const compound = parseSimple(s, true);
    if (
      compound.element === null &&
      compound.attributes.length === 0 &&
      compound.classes.length === 0 &&
      compound.not.length === 0
    ) {
      s.fail(
        "a selector needs an element, attribute or class condition ('*' alone matches everything)",
      );
    }
    result.push(compound);
    s.skipSpaces();
    if (s.done()) break;
    if (s.peek() === ',') {
      s.pos++;
      s.skipSpaces();
      continue;
    }
    s.fail(
      /[>+~A-Za-z.[*]/.test(s.peek())
        ? 'combinators are not supported; a selector must describe a single element'
        : `unexpected character '${s.peek()}'`,
    );
  }
  return result;
}

function matchesSimple(sel: SimpleSelector, el: ElementDescription): boolean {
  if (sel.element !== null && sel.element !== el.tagName.toLowerCase()) return false;
  for (const attr of sel.attributes) {
    const actual = el.attributes[attr.name];
    if (actual === undefined) return false;
    if (attr.value !== null && actual !== attr.value) return false;
  }
  for (const cls of sel.classes) {
    if (!el.classes.includes(cls)) return false;
  }
  return true;
}

/** Whether `el` matches any selector in the list. */
export function matchesSelector(
  selectors: readonly CssSelector[],
  el: ElementDescription,
): boolean {
  return selectors.some(
    (sel) => matchesSimple(sel, el) && !sel.not.some((neg) => matchesSimple(neg, el)),
  );
}

/** Canonical text for a selector, used to compare selectors for equality. */
export function stringifySelector(selectors: readonly CssSelector[]): string {
  const simple = (s: SimpleSelector): string =>
    (s.element ?? (s.attributes.length || s.classes.length ? '' : '*')) +
    s.attributes
      .map((a) => (a.value === null ? `[${a.name}]` : `[${a.name}="${a.value}"]`))
      .join('') +
    s.classes.map((c) => `.${c}`).join('');
  return selectors
    .map((s) => simple(s) + s.not.map((n) => `:not(${simple(n)})`).join(''))
    .join(', ');
}

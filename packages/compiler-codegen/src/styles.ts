/**
 * Emulated style encapsulation (ARCHITECTURE §3.6): rewrites component CSS
 * so it only applies inside the component.
 *
 * - Every compound selector gets the content attribute:
 *   `.a > p:hover` → `.a[c] > p[c]:hover`
 * - `:host` → `[h]`, `:host(.x)` → `.x[h]`
 * - `:host-context(.x) p` → `.x[h] p[c], .x [h] p[c]` (at the start of a
 *   selector)
 * - `@media`, `@supports`, `@container`, `@layer` blocks are processed
 *   recursively; other at-rules (`@keyframes`, `@font-face`, `@import`, …)
 *   are copied unchanged.
 */

const RECURSIVE_AT_RULES = new Set([
  'media',
  'supports',
  'container',
  'layer',
  'document',
  'scope',
]);

/**
 * End of an unquoted `url(…)` token starting at `i` (the index after its
 * `)`), or -1 when there is none at `i`. Such a token may contain `}`, `;`
 * or `(` — it is one token, as in the CSS tokenizer.
 */
function unquotedUrlEnd(text: string, i: number): number {
  if (!/^url\(/i.test(text.slice(i, i + 4)) || /[\w-]/.test(text[i - 1] ?? '')) return -1;
  let j = i + 4;
  while (/\s/.test(text[j] ?? '')) j++;
  if (text[j] === '"' || text[j] === "'") return -1;
  for (; j < text.length; j++) {
    if (text[j] === '\\') j++;
    else if (text[j] === ')') return j + 1;
  }
  return text.length;
}

/** Index of the next `stop` char at nesting depth 0, outside strings; -1 if none. */
function findTopLevel(text: string, from: number, stops: string): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = from; i < text.length; i++) {
    const ch = text[i] as string;
    if (quote !== null) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '\\') {
      i++; // an escaped character is never syntax
      continue;
    }
    const url = ch === 'u' || ch === 'U' ? unquotedUrlEnd(text, i) : -1;
    if (url !== -1) {
      i = url - 1;
      continue;
    }
    if (depth === 0 && stops.includes(ch)) return i;
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
  }
  return -1;
}

function stripComments(css: string): string {
  let out = '';
  let quote: string | null = null;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i] as string;
    if (quote !== null) {
      out += ch;
      if (ch === '\\') out += css[++i] ?? '';
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? css.length : end + 1;
      continue;
    }
    out += ch;
  }
  return out;
}

/** Splits at top-level commas. */
function splitList(selector: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (;;) {
    const comma = findTopLevel(selector, start, ',');
    if (comma === -1) {
      parts.push(selector.slice(start));
      return parts;
    }
    parts.push(selector.slice(start, comma));
    start = comma + 1;
  }
}

/** Adds the content attribute to one compound selector (no combinators). */
function scopeCompound(compound: string, contentAttr: string, hostAttr: string): string {
  if (compound.startsWith(':host')) {
    const rest = compound.slice(':host'.length);
    if (rest.startsWith('(')) {
      const close = findTopLevel(rest, 1, ')');
      const inner = close === -1 ? rest.slice(1) : rest.slice(1, close);
      const after = close === -1 ? '' : rest.slice(close + 1);
      return `${inner.trim()}[${hostAttr}]${after}`;
    }
    return `[${hostAttr}]${rest}`;
  }
  // Insert before the first top-level pseudo-class/element.
  const colon = findTopLevel(compound, 0, ':');
  return colon === -1
    ? `${compound}[${contentAttr}]`
    : `${compound.slice(0, colon)}[${contentAttr}]${compound.slice(colon)}`;
}

/** Scopes one complex selector, keeping its combinators. */
function scopeComplex(selector: string, contentAttr: string, hostAttr: string): string {
  const trimmed = selector.trim();
  if (trimmed.startsWith(':host-context(')) {
    // The host itself, or any ancestor of it, matches the context selector.
    const close = findTopLevel(trimmed, ':host-context('.length, ')');
    const context = trimmed.slice(':host-context('.length, close === -1 ? undefined : close).trim();
    const rest = close === -1 ? '' : trimmed.slice(close + 1);
    return `${scopeComplex(`:host(${context})${rest}`, contentAttr, hostAttr)}, ${context} ${scopeComplex(`:host${rest}`, contentAttr, hostAttr)}`;
  }
  let out = '';
  let compound = '';
  let i = 0;
  const flush = (): void => {
    if (compound !== '') out += scopeCompound(compound, contentAttr, hostAttr);
    compound = '';
  };
  while (i < trimmed.length) {
    const ch = trimmed[i] as string;
    if (ch === '[' || ch === '(') {
      const close = findTopLevel(trimmed, i + 1, ch === '[' ? ']' : ')');
      const end = close === -1 ? trimmed.length : close + 1;
      compound += trimmed.slice(i, end);
      i = end;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const end = trimmed.indexOf(ch, i + 1);
      compound += trimmed.slice(i, end === -1 ? trimmed.length : end + 1);
      i = end === -1 ? trimmed.length : end + 1;
      continue;
    }
    if (/\s/.test(ch) || ch === '>' || ch === '+' || ch === '~') {
      flush();
      let combinator = '';
      while (i < trimmed.length && /[\s>+~]/.test(trimmed[i] as string))
        combinator += trimmed[i++] as string;
      const symbol = combinator.trim();
      out += symbol === '' ? ' ' : ` ${symbol} `;
      continue;
    }
    compound += ch;
    i++;
  }
  flush();
  return out;
}

function scopeSelectorList(prelude: string, contentAttr: string, hostAttr: string): string {
  return splitList(prelude)
    .map((s) => scopeComplex(s, contentAttr, hostAttr))
    .join(', ');
}

function processBlock(css: string, contentAttr: string, hostAttr: string): string {
  let out = '';
  let i = 0;
  while (i < css.length) {
    const brace = findTopLevel(css, i, '{;');
    if (brace === -1) {
      out += css.slice(i);
      break;
    }
    const prelude = css.slice(i, brace).trim();
    if (css[brace] === ';') {
      out += `${prelude};`;
      i = brace + 1;
      continue;
    }
    const close = findTopLevel(css, brace + 1, '}');
    const end = close === -1 ? css.length : close;
    const body = css.slice(brace + 1, end);
    if (prelude.startsWith('@')) {
      const name = /^@([\w-]+)/.exec(prelude)?.[1]?.toLowerCase() ?? '';
      out += RECURSIVE_AT_RULES.has(name)
        ? `${prelude}{${processBlock(body, contentAttr, hostAttr)}}`
        : `${prelude}{${body}}`;
    } else if (prelude !== '') {
      out += `${scopeSelectorList(prelude, contentAttr, hostAttr)}{${body}}`;
    }
    i = end + 1;
  }
  return out;
}

/** Rewrites `css` for emulated encapsulation. */
export function scopeCss(css: string, contentAttr: string, hostAttr: string): string {
  return processBlock(stripComments(css), contentAttr, hostAttr);
}

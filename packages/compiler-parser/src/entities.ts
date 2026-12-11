/**
 * HTML character references. Numeric references (`&#64;`, `&#x40;`) are
 * fully supported. Named references are limited to the set below, which
 * covers markup escapes, typography, common symbols and arrows. An unknown
 * name is reported as LIPI-1003 with a hint to use the numeric form.
 */
export const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  // Markup and template escapes
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  commat: '@',
  lbrace: '{',
  rbrace: '}',
  lcub: '{',
  rcub: '}',
  // Typography
  shy: '­',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  sbquo: '‚',
  ldquo: '“',
  rdquo: '”',
  bdquo: '„',
  laquo: '«',
  raquo: '»',
  lsaquo: '‹',
  rsaquo: '›',
  hellip: '…',
  bull: '•',
  middot: '·',
  prime: '′',
  Prime: '″',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  zwnj: '‌',
  zwj: '‍',
  lrm: '‎',
  rlm: '‏',
  iexcl: '¡',
  iquest: '¿',
  // Symbols
  copy: '©',
  reg: '®',
  trade: '™',
  sect: '§',
  para: '¶',
  deg: '°',
  plusmn: '±',
  times: '×',
  divide: '÷',
  minus: '−',
  frac12: '½',
  frac14: '¼',
  frac34: '¾',
  sup1: '¹',
  sup2: '²',
  sup3: '³',
  micro: 'µ',
  permil: '‰',
  infin: '∞',
  ne: '≠',
  le: '≤',
  ge: '≥',
  asymp: '≈',
  dagger: '†',
  Dagger: '‡',
  loz: '◊',
  spades: '♠',
  clubs: '♣',
  hearts: '♥',
  diams: '♦',
  check: '✓',
  star: '☆',
  starf: '★',
  // Currency
  cent: '¢',
  pound: '£',
  yen: '¥',
  euro: '€',
  curren: '¤',
  inr: '₹',
  // Arrows
  larr: '←',
  uarr: '↑',
  rarr: '→',
  darr: '↓',
  harr: '↔',
  lArr: '⇐',
  uArr: '⇑',
  rArr: '⇒',
  dArr: '⇓',
  hArr: '⇔',
};

/** Result of decoding the reference that starts at `source[at] === '&'`. */
export type EntityMatch =
  | { readonly kind: 'decoded'; readonly value: string; readonly length: number }
  | { readonly kind: 'unknown'; readonly name: string; readonly length: number }
  | { readonly kind: 'invalid-number'; readonly length: number }
  | { readonly kind: 'none' };

/**
 * Recognizes `&name;`, `&#123;` and `&#x7B;` at `at`. Anything else (for
 * example a lone `&` in `a & b`) is `none` and stays literal text.
 */
export function matchEntity(source: string, at: number): EntityMatch {
  const numeric = /^&#(?:[xX]([0-9a-fA-F]{1,6})|([0-9]{1,7}));/.exec(source.slice(at, at + 12));
  if (numeric) {
    const code =
      numeric[1] !== undefined ? parseInt(numeric[1], 16) : parseInt(numeric[2] as string, 10);
    if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
      return { kind: 'invalid-number', length: numeric[0].length };
    }
    return { kind: 'decoded', value: String.fromCodePoint(code), length: numeric[0].length };
  }
  const named = /^&([A-Za-z][A-Za-z0-9]{0,31});/.exec(source.slice(at, at + 34));
  if (named) {
    const name = named[1] as string;
    const value = NAMED_ENTITIES[name];
    return value === undefined
      ? { kind: 'unknown', name, length: named[0].length }
      : { kind: 'decoded', value, length: named[0].length };
  }
  return { kind: 'none' };
}

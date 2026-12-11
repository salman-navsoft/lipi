/**
 * Row data shared by every benchmark app, so all frameworks render exactly
 * the same labels. The word lists and the row shape follow the
 * js-framework-benchmark convention ("adjective colour noun").
 *
 * Labels come from a seeded generator instead of `Math.random`: every
 * framework gets the same sequence of labels after a page load, so text
 * length can't differ between frameworks.
 */

const ADJECTIVES = [
  'pretty',
  'large',
  'big',
  'small',
  'tall',
  'short',
  'long',
  'handsome',
  'plain',
  'quaint',
  'clean',
  'elegant',
  'easy',
  'angry',
  'crazy',
  'helpful',
  'mushy',
  'odd',
  'unsightly',
  'adorable',
  'important',
  'inexpensive',
  'cheap',
  'expensive',
  'fancy',
];
const COLOURS = [
  'red',
  'yellow',
  'blue',
  'green',
  'pink',
  'brown',
  'purple',
  'brown',
  'white',
  'black',
  'orange',
];
const NOUNS = [
  'table',
  'chair',
  'house',
  'bbq',
  'desk',
  'car',
  'pony',
  'cookie',
  'sandwich',
  'burger',
  'pizza',
  'mouse',
  'keyboard',
];

export interface RowData {
  readonly id: number;
  readonly label: string;
}

let seed = 0x2f6b_4e1d;
let nextId = 1;

/** Mulberry32: a small, fast, seeded PRNG. Returns an integer in [0, max). */
function random(max: number): number {
  seed = (seed + 0x6d2b_79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * max);
}

/** Creates `count` rows with fresh, increasing ids. */
export function buildData(count: number): RowData[] {
  const rows = new Array<RowData>(count);
  for (let i = 0; i < count; i++) {
    rows[i] = {
      id: nextId++,
      label: `${ADJECTIVES[random(ADJECTIVES.length)] ?? ''} ${COLOURS[random(COLOURS.length)] ?? ''} ${NOUNS[random(NOUNS.length)] ?? ''}`,
    };
  }
  return rows;
}

/** The suffix that "update every 10th row" appends. */
export const UPDATE_SUFFIX = ' !!!';

/** The two row indexes that "swap rows" exchanges (needs at least 999 rows). */
export const SWAP_A = 1;
export const SWAP_B = 998;

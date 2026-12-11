/**
 * Decoded text with a map back to source offsets. Entity decoding (`&amp;`
 * → `&`) changes lengths, so expressions parsed from decoded text need the
 * map to report exact spans in the original template.
 */

export interface DecodedText {
  readonly text: string;
  /** Source offset of the first character. */
  readonly start: number;
  /**
   * Only present when decoding changed lengths: `offsets[i]` is the source
   * offset of decoded character `i`, and `offsets[text.length]` the offset
   * just past the end. When `null`, character `i` is at `start + i`.
   */
  readonly offsets: readonly number[] | null;
}

/** Text that was copied verbatim from `source[start, start + text.length)`. */
export function verbatim(text: string, start: number): DecodedText {
  return { text, start, offsets: null };
}

/** Source offset of decoded index `i` (clamped to the end). */
export function sourceOffset(decoded: DecodedText, i: number): number {
  const clamped = Math.max(0, Math.min(i, decoded.text.length));
  return decoded.offsets === null ? decoded.start + clamped : (decoded.offsets[clamped] as number);
}

/** The decoded range `[from, to)` as its own DecodedText. */
export function slice(decoded: DecodedText, from: number, to: number): DecodedText {
  const text = decoded.text.slice(from, to);
  if (decoded.offsets === null) return { text, start: decoded.start + from, offsets: null };
  const offsets = decoded.offsets.slice(from, to + 1);
  return { text, start: offsets[0] as number, offsets };
}

/**
 * Builds decoded text from verbatim source chunks and decoded characters.
 * The offset map is only materialized once a decoded character is added.
 */
export class TextBuilder {
  private text = '';
  private offsets: number[] | null = null;
  private readonly source: string;
  private readonly start: number;

  constructor(source: string, start: number) {
    this.source = source;
    this.start = start;
  }

  get length(): number {
    return this.text.length;
  }

  /** Appends `source[from, to)` unchanged. */
  appendVerbatim(from: number, to: number): void {
    if (to <= from) return;
    this.text += this.source.slice(from, to);
    if (this.offsets !== null) for (let i = from; i < to; i++) this.offsets.push(i);
  }

  /** Appends `value`, which decodes the source text starting at `at`. */
  appendDecoded(value: string, at: number): void {
    if (this.offsets === null) {
      this.offsets = [];
      for (let i = 0; i < this.text.length; i++) this.offsets.push(this.start + i);
    }
    for (let i = 0; i < value.length; i++) this.offsets.push(at);
    this.text += value;
  }

  finish(end: number): DecodedText {
    if (this.offsets === null) return { text: this.text, start: this.start, offsets: null };
    return { text: this.text, start: this.start, offsets: [...this.offsets, end] };
  }
}

/** Trims whitespace, keeping the offset map aligned. */
export function trim(decoded: DecodedText): DecodedText {
  let from = 0;
  let to = decoded.text.length;
  while (from < to && isWhitespace(decoded.text.charCodeAt(from))) from++;
  while (to > from && isWhitespace(decoded.text.charCodeAt(to - 1))) to--;
  return slice(decoded, from, to);
}

export function isWhitespace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12;
}

export function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

export function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

export function isIdentifierStart(code: number): boolean {
  return isAsciiLetter(code) || code === 95 /* _ */ || code === 36; /* $ */
}

export function isIdentifierPart(code: number): boolean {
  return isIdentifierStart(code) || isDigit(code);
}

export const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

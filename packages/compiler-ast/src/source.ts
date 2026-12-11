/**
 * Source positions. AST nodes store only offsets (`Span`); line and column
 * are computed on demand from the {@link SourceFile}, which keeps nodes small
 * and parsing fast.
 */

/** Half-open range `[start, end)` of UTF-16 offsets into the template text. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/** A human-readable position. `line` and `column` are 1-based. */
export interface SourceLocation {
  readonly offset: number;
  readonly line: number;
  readonly column: number;
}

export function span(start: number, end: number): Span {
  return { start, end };
}

/** Template text plus a line index for offset → line/column conversion. */
export class SourceFile {
  readonly text: string;
  /** Display name, e.g. the template's file path. */
  readonly url: string;
  /** Built on first use: parsing a valid template never needs it. */
  private lineIndex: number[] | null = null;

  constructor(text: string, url = 'template.html') {
    this.text = text;
    this.url = url;
  }

  private get lineStarts(): number[] {
    if (this.lineIndex !== null) return this.lineIndex;
    const starts = [0];
    const text = this.text;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      if (ch === 10 /* \n */) {
        starts.push(i + 1);
      } else if (ch === 13 /* \r */) {
        if (text.charCodeAt(i + 1) === 10) i++;
        starts.push(i + 1);
      }
    }
    this.lineIndex = starts;
    return starts;
  }

  /** Converts an offset (clamped to the text) to a 1-based line/column. */
  location(offset: number): SourceLocation {
    const clamped = Math.max(0, Math.min(offset, this.text.length));
    let lo = 0;
    let hi = this.lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((this.lineStarts[mid] as number) <= clamped) lo = mid;
      else hi = mid - 1;
    }
    return { offset: clamped, line: lo + 1, column: clamped - (this.lineStarts[lo] as number) + 1 };
  }

  /** The text of the given 1-based line, without its line terminator. */
  lineText(line: number): string {
    const start = this.lineStarts[line - 1];
    if (start === undefined) return '';
    const next = this.lineStarts[line];
    let end = next ?? this.text.length;
    while (end > start && /[\r\n]/.test(this.text[end - 1] as string)) end--;
    return this.text.slice(start, end);
  }

  get lineCount(): number {
    return this.lineStarts.length;
  }
}

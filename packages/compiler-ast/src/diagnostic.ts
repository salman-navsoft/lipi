import type { Span } from './source.js';

/**
 * A compiler message. Codes: `LIPI-1xxx` parser, `LIPI-2xxx` analysis,
 * `LIPI-3xxx` code generation (ARCHITECTURE §2.4).
 */
export interface Diagnostic {
  readonly code: string;
  readonly message: string;
  readonly severity: 'error' | 'warning';
  readonly span: Span;
  /** How to fix it, when there is a clear suggestion. */
  readonly hint?: string;
}

/** Whether any of the diagnostics has severity `'error'`. */
export function hasErrors(diagnostics: readonly Diagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === 'error');
}

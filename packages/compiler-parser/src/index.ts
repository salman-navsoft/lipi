/**
 * @lipi-js/compiler-parser — hand-written lexer and parser for LIPI templates
 * and template expressions. Workspace-internal (ADR-012); use
 * `@lipi-js/compiler` from outside the compiler.
 */
import { SourceFile, type Diagnostic, type TemplateNode } from '@lipi-js/compiler-ast';
import { DiagnosticSink } from './diagnostics.js';
import {
  parseExpression as parseExpressionText,
  type ExpressionMode,
} from './expression-parser.js';
import { tokenize } from './lexer.js';
import { parseTokens } from './parser.js';
import { verbatim } from './text.js';

/** Options for `parseTemplate()`. */
export interface ParseTemplateOptions {
  /** File name used in diagnostics. */
  url?: string;
}

/** The result of `parseTemplate()`: the node tree, any diagnostics and the source file. */
export interface ParsedTemplate {
  readonly nodes: TemplateNode[];
  readonly diagnostics: Diagnostic[];
  readonly source: SourceFile;
}

/** Parses a template. Never throws for invalid input; see `diagnostics`. */
export function parseTemplate(
  template: string,
  options: ParseTemplateOptions = {},
): ParsedTemplate {
  const sink = new DiagnosticSink();
  const nodes = parseTokens(tokenize(template, sink), sink);
  return { nodes, diagnostics: sink.list, source: new SourceFile(template, options.url) };
}

/** Parses a standalone expression (spans are offsets into `expression`). */
export function parseExpression(expression: string, mode: ExpressionMode = 'binding') {
  const sink = new DiagnosticSink();
  const ast = parseExpressionText(verbatim(expression, 0), mode, sink);
  return { ast, diagnostics: sink.list };
}

export { Code } from './diagnostics.js';
export type { ExpressionMode } from './expression-parser.js';
export { tokenize, type Token } from './lexer.js';
export { NAMED_ENTITIES } from './entities.js';

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

import type { Diagnostic, SourceFile } from '@lipi-js/compiler-ast';

/**
 * Formats a diagnostic with its location and a code frame:
 *
 * ```text
 * home.component.html:3:12 - error LIPI-1303: Bindings cannot contain assignments.
 *
 *   3 |   <h2>{{ a = 1 }}</h2>
 *     |            ^
 *   hint: Assignments are only allowed in event handlers such as (click).
 * ```
 */
export function formatDiagnostic(diagnostic: Diagnostic, source: SourceFile): string {
  const start = source.location(diagnostic.span.start);
  const end = source.location(diagnostic.span.end);
  const header = `${source.url}:${start.line}:${start.column} - ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}`;

  const lineText = source.lineText(start.line);
  const gutter = String(start.line).length;
  const width =
    end.line === start.line
      ? Math.max(1, end.column - start.column)
      : Math.max(1, lineText.length - start.column + 1);
  const pad = ' '.repeat(gutter);
  // Preserve tabs so the caret lines up under the source text.
  const indent = lineText.slice(0, start.column - 1).replace(/[^\t]/g, ' ');

  const lines = [
    header,
    '',
    `  ${String(start.line)} | ${lineText}`,
    `  ${pad} | ${indent}${'^'.repeat(width)}`,
  ];
  if (diagnostic.hint !== undefined) lines.push(`  hint: ${diagnostic.hint}`);
  return lines.join('\n');
}

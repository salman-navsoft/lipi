import type { Diagnostic, Span } from '@lipi-js/compiler-ast';

/** Parser diagnostic codes (documented in docs/template-grammar.md). */
export const Code = {
  // Lexer — 10xx
  UnterminatedTag: 'LIPI-1001',
  InvalidAttribute: 'LIPI-1002',
  UnknownEntity: 'LIPI-1003',
  UnterminatedInterpolation: 'LIPI-1004',
  UnterminatedComment: 'LIPI-1005',
  IncompleteBlock: 'LIPI-1006',
  InvalidLet: 'LIPI-1007',
  InvalidClosingTag: 'LIPI-1008',
  InvalidNumericEntity: 'LIPI-1009',
  // Elements & attributes — 11xx
  UnexpectedClosingTag: 'LIPI-1101',
  UnclosedElement: 'LIPI-1102',
  VoidClosingTag: 'LIPI-1103',
  InvalidSelfClosing: 'LIPI-1104',
  DuplicateAttribute: 'LIPI-1105',
  InvalidBinding: 'LIPI-1106',
  ScriptNotAllowed: 'LIPI-1107',
  ClosingTagCrossesBlock: 'LIPI-1108',
  // Blocks — 12xx
  UnknownBlock: 'LIPI-1201',
  UnexpectedBlockClose: 'LIPI-1202',
  UnclosedBlock: 'LIPI-1203',
  MisplacedConnectedBlock: 'LIPI-1204',
  InvalidBlockParameters: 'LIPI-1205',
  InvalidSwitchContent: 'LIPI-1206',
  // Expressions — 13xx
  UnexpectedToken: 'LIPI-1301',
  UnsupportedSyntax: 'LIPI-1302',
  AssignmentNotAllowed: 'LIPI-1303',
  PipeNotAllowed: 'LIPI-1304',
  InvalidAssignmentTarget: 'LIPI-1305',
  ArrowNotAllowed: 'LIPI-1306',
  EmptyExpression: 'LIPI-1307',
  UnterminatedString: 'LIPI-1308',
  InvalidCharacter: 'LIPI-1309',
} as const;

export type Code = (typeof Code)[keyof typeof Code];

/** Collects diagnostics; parsing never throws for invalid input. */
export class DiagnosticSink {
  readonly list: Diagnostic[] = [];

  error(code: Code, message: string, span: Span, hint?: string): void {
    this.list.push(
      hint === undefined
        ? { code, message, severity: 'error', span }
        : { code, message, severity: 'error', span, hint },
    );
  }
}

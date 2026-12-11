/**
 * Template AST (ARCHITECTURE §7). Produced by `@lipi-js/compiler-parser`,
 * consumed by analysis and lowering. Plain data: safe to snapshot and to
 * serialize.
 */
import type { Expression, Interpolation } from './expression.js';
import type { Span } from './source.js';

/** `name="value"` or a bare `name`. */
export interface TextAttribute {
  readonly kind: 'TextAttribute';
  readonly name: string;
  readonly value: string;
  readonly span: Span;
  readonly nameSpan: Span;
  readonly valueSpan: Span | null;
}

/**
 * - `property`: `[value]="x"`, or `title="a {{b}}"` (interpolated attribute)
 * - `attribute`: `[attr.aria-label]="x"`
 * - `class`: `[class.active]="x"`;  `classMap`: `[class]="x"`
 * - `style`: `[style.width.px]="x"`; `styleMap`: `[style]="x"`
 */
export type BindingType = 'property' | 'attribute' | 'class' | 'classMap' | 'style' | 'styleMap';

export interface BoundAttribute {
  readonly kind: 'BoundAttribute';
  readonly type: BindingType;
  /** Property, attribute, class or style name (empty for `classMap`/`styleMap`). */
  readonly name: string;
  /** Unit of a style binding, e.g. `px` in `[style.width.px]`. */
  readonly unit: string | null;
  readonly value: Expression;
  readonly span: Span;
  readonly nameSpan: Span;
  readonly valueSpan: Span;
}

/** `(click)="handler()"`, `(keydown.enter)="…"`, `(window:resize)="…"`. */
export interface BoundEvent {
  readonly kind: 'BoundEvent';
  readonly name: string;
  /** Global target for `(window:x)` / `(document:x)`. */
  readonly target: 'window' | 'document' | null;
  /** Dot-separated suffixes, e.g. `['enter']` for `(keydown.enter)`. */
  readonly modifiers: readonly string[];
  readonly handler: Expression;
  readonly span: Span;
  readonly nameSpan: Span;
  readonly valueSpan: Span;
}

/** `[(name)]="target"`: property binding plus `nameChange` event. */
export interface TwoWayBinding {
  readonly kind: 'TwoWayBinding';
  readonly name: string;
  readonly value: Expression;
  readonly span: Span;
  readonly nameSpan: Span;
  readonly valueSpan: Span;
}

/** `#name` or `#name="exportAs"`. */
export interface Reference {
  readonly kind: 'Reference';
  readonly name: string;
  /** The `exportAs` name, or an empty string. */
  readonly value: string;
  readonly span: Span;
  readonly nameSpan: Span;
}

/**
 * `*name="microsyntax"`. The parser desugars it: the element is wrapped in an
 * `<ng-template>` whose inputs and `let-` attributes come from the
 * microsyntax. Kept on the AST (in `structural` of the wrapper's source
 * element only for diagnostics) with its parsed parts.
 */
export interface StructuralAttribute {
  readonly kind: 'StructuralAttribute';
  readonly name: string;
  readonly value: string;
  readonly span: Span;
  readonly nameSpan: Span;
  readonly valueSpan: Span | null;
  /** Desugared `[name…]` bindings. */
  readonly inputs: readonly BoundAttribute[];
  /** Desugared `let-x="key"` variables. */
  readonly variables: readonly TextAttribute[];
}

export interface Element {
  readonly kind: 'Element';
  /** As written (case preserved, e.g. SVG `foreignObject`). */
  readonly name: string;
  readonly attributes: readonly TextAttribute[];
  readonly inputs: readonly BoundAttribute[];
  readonly outputs: readonly BoundEvent[];
  readonly twoWayBindings: readonly TwoWayBinding[];
  readonly references: readonly Reference[];
  readonly structural: readonly StructuralAttribute[];
  readonly children: readonly TemplateNode[];
  /** From `<` of the start tag to `>` of the end tag (or of the start tag). */
  readonly span: Span;
  readonly startTagSpan: Span;
  /** `null` for void, self-closing and unclosed elements. */
  readonly endTagSpan: Span | null;
  readonly nameSpan: Span;
  readonly selfClosing: boolean;
}

export interface Text {
  readonly kind: 'Text';
  /** Entity-decoded text. */
  readonly value: string;
  readonly span: Span;
}

/** Text containing at least one `{{ }}`. */
export interface BoundText {
  readonly kind: 'BoundText';
  readonly value: Interpolation;
  readonly span: Span;
}

export interface Comment {
  readonly kind: 'Comment';
  readonly value: string;
  readonly span: Span;
}

/** A local name introduced by a block: `@for` item, `let i = $index`, `@if (…; as x)`. */
export interface Variable {
  readonly name: string;
  /** The context value it refers to (`$index`, …), or an empty string. */
  readonly value: string;
  readonly span: Span;
}

export interface IfBranch {
  readonly kind: 'IfBranch';
  /** `null` for the final `@else`. */
  readonly condition: Expression | null;
  readonly alias: Variable | null;
  readonly children: readonly TemplateNode[];
  readonly span: Span;
}

export interface IfBlock {
  readonly kind: 'IfBlock';
  /** `@if`, then any `@else if`, then optionally `@else`. */
  readonly branches: readonly IfBranch[];
  readonly span: Span;
}

export interface ForEmpty {
  readonly kind: 'ForEmpty';
  readonly children: readonly TemplateNode[];
  readonly span: Span;
}

/** Names usable in `@for (…; let name = $x)`. */
export const FOR_CONTEXT_VARIABLES = [
  '$index',
  '$first',
  '$last',
  '$even',
  '$odd',
  '$count',
] as const;

export interface ForBlock {
  readonly kind: 'ForBlock';
  readonly item: Variable;
  readonly expression: Expression;
  readonly track: Expression;
  /** Aliases declared with `let`, e.g. `let i = $index`. */
  readonly contextVariables: readonly Variable[];
  readonly children: readonly TemplateNode[];
  readonly empty: ForEmpty | null;
  readonly span: Span;
}

export interface SwitchCase {
  readonly kind: 'SwitchCase';
  /** `null` for `@default`. */
  readonly expression: Expression | null;
  readonly children: readonly TemplateNode[];
  readonly span: Span;
}

export interface SwitchBlock {
  readonly kind: 'SwitchBlock';
  readonly expression: Expression;
  readonly cases: readonly SwitchCase[];
  readonly span: Span;
}

/** `@let name = expression;` */
export interface LetDeclaration {
  readonly kind: 'LetDeclaration';
  readonly name: string;
  readonly nameSpan: Span;
  readonly value: Expression;
  readonly span: Span;
}

/** A top-level or child node of a template tree (elements, text, blocks and `@let`). */
export type TemplateNode =
  Element | Text | BoundText | Comment | IfBlock | ForBlock | SwitchBlock | LetDeclaration;

/** Every node kind that can appear in a template tree, including nested parts. */
export type AnyTemplateNode =
  | TemplateNode
  | IfBranch
  | ForEmpty
  | SwitchCase
  | TextAttribute
  | BoundAttribute
  | BoundEvent
  | TwoWayBinding
  | Reference
  | StructuralAttribute;

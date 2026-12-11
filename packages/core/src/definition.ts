/**
 * Component definitions: the normalized, validated form of component
 * metadata. The runtime only ever reads definitions, never decorators
 * (ARCHITECTURE §3.2). The `@Component` decorator and, from STEP 6,
 * compiler-generated code both create them with {@link defineComponent}.
 */
import {
  ViewEncapsulation,
  type ComponentImport,
  type ComponentMetadata,
  type Type,
} from './metadata.js';
import type { Injector, Provider } from '@lipi-js/di';
import type { Signal } from '@lipi-js/reactivity';
import { parseSelector, type CssSelector } from './selector.js';

/**
 * Version of the definition shape. Bumped whenever compiler output and
 * runtime expectations change incompatibly (ADR-012).
 */
export const DEFINITION_VERSION = 1;

/** Key of the static property that holds a class's component definition. */
export const COMPONENT_DEF: unique symbol = Symbol.for('lipi.componentDef') as never;

export type TemplateSource =
  | { readonly kind: 'inline'; readonly source: string }
  | { readonly kind: 'url'; readonly url: string };

export type StyleSource =
  | { readonly kind: 'inline'; readonly source: string }
  | { readonly kind: 'url'; readonly url: string };

/**
 * Per-instance context passed to a render function (ADR-006): bindings that
 * read plain (non-signal) fields also read `refresh`, and template event
 * handlers call `markForCheck()` afterwards so those bindings re-evaluate.
 */
export interface RenderContext {
  readonly refresh: Signal<number>;
  markForCheck(): void;
  /** The component's injector: the parent of its child components' injectors. */
  readonly injector: Injector;
  /** Content projected by the parent, one entry per `<ng-content>` slot (runtime views). */
  readonly projection: readonly (object | null)[];
  /** The component's host element. */
  readonly host: Element;
}

/**
 * Creates a component's DOM for `instance`. Produced by the compiler (STEP 6)
 * or written by hand; called by `@lipi-js/runtime` inside the component's view
 * scope. Returns a Node (element, text or fragment).
 */
// Method syntax keeps the parameter bivariant, so ComponentDef<T> remains
// assignable to ComponentDef<unknown>.
export type ComponentRenderFn<T = unknown> = {
  render(instance: T, context: RenderContext): unknown;
}['render'];

/** Output of template compilation attached to a definition. */
export interface CompiledTemplate<T = unknown> {
  readonly render: ComponentRenderFn<T>;
  /** Component CSS, already scoped by the compiler for emulated encapsulation. */
  readonly styles?: readonly string[];
  /** Scope id used in the `_lipi-h-<id>`/`_lipi-c-<id>` style attributes. */
  readonly scopeId?: string;
}

export interface ComponentDef<T = unknown> {
  readonly version: typeof DEFINITION_VERSION;
  readonly type: Type<T>;
  readonly name: string;
  /** The selector as written, or `null`. */
  readonly selector: string | null;
  /** Parsed selector list; empty when there is no selector. */
  readonly selectors: readonly CssSelector[];
  /** Element name of the first selector, used for host elements; `null` if it has none. */
  readonly hostTagName: string | null;
  readonly template: TemplateSource;
  readonly styles: readonly StyleSource[];
  readonly encapsulation: ViewEncapsulation;
  /** Returns the raw `imports` (evaluated lazily to allow forward references). */
  readonly imports: () => readonly ComponentImport[];
  /** Providers of the component's own injector. */
  readonly providers: readonly Provider[];
  /**
   * The compiled template, or `null` for components defined by the
   * `@Component` decorator without compilation (they can't be rendered).
   */
  readonly render: ComponentRenderFn<T> | null;
  /** Compiled CSS to inject once per component type (empty if none). */
  readonly compiledStyles: readonly string[];
  /** Style scope id for emulated encapsulation, or `null`. */
  readonly scopeId: string | null;
}

const ALLOWED_KEYS = new Set([
  'selector',
  'template',
  'templateUrl',
  'styles',
  'styleUrl',
  'styleUrls',
  'imports',
  'encapsulation',
  'providers',
]);
const ENCAPSULATIONS = new Set<string>(Object.values(ViewEncapsulation));

function invalid(name: string, reason: string): Error {
  return new Error(`LIPI-C003: Invalid @Component metadata on '${name}': ${reason}`);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function normalizeTemplate(name: string, meta: Record<string, unknown>): TemplateSource {
  const { template, templateUrl } = meta;
  if (template !== undefined && templateUrl !== undefined) {
    throw invalid(name, "use either 'template' or 'templateUrl', not both.");
  }
  if (template !== undefined) {
    if (typeof template !== 'string') throw invalid(name, "'template' must be a string.");
    return { kind: 'inline', source: template };
  }
  if (templateUrl !== undefined) {
    if (!isNonEmptyString(templateUrl)) {
      throw invalid(name, "'templateUrl' must be a non-empty string.");
    }
    return { kind: 'url', url: templateUrl };
  }
  throw invalid(name, "a 'template' or 'templateUrl' is required.");
}

function normalizeStyles(name: string, meta: Record<string, unknown>): StyleSource[] {
  const { styles, styleUrl, styleUrls } = meta;
  const result: StyleSource[] = [];

  if (styles !== undefined) {
    const list: unknown[] =
      typeof styles === 'string' ? [styles] : Array.isArray(styles) ? styles : [null];
    for (const s of list) {
      if (typeof s !== 'string')
        throw invalid(name, "'styles' must be a string or an array of strings.");
      result.push({ kind: 'inline', source: s });
    }
  }
  if (styleUrl !== undefined && styleUrls !== undefined) {
    throw invalid(name, "use either 'styleUrl' or 'styleUrls', not both.");
  }
  if (styleUrl !== undefined) {
    if (!isNonEmptyString(styleUrl)) throw invalid(name, "'styleUrl' must be a non-empty string.");
    result.push({ kind: 'url', url: styleUrl });
  }
  if (styleUrls !== undefined) {
    if (!Array.isArray(styleUrls) || !styleUrls.every(isNonEmptyString)) {
      throw invalid(name, "'styleUrls' must be an array of non-empty strings.");
    }
    for (const url of styleUrls) result.push({ kind: 'url', url });
  }
  return result;
}

function normalizeImports(name: string, imports: unknown): () => readonly ComponentImport[] {
  if (imports === undefined) return () => [];
  if (Array.isArray(imports)) {
    const list = imports as readonly ComponentImport[];
    return () => list;
  }
  // Arrow functions have no `prototype`; classes do. This keeps a mistaken
  // `imports: SomeComponent` from being called as a lazy-imports function.
  if (typeof imports === 'function' && !Object.hasOwn(imports, 'prototype')) {
    return imports as () => readonly ComponentImport[];
  }
  throw invalid(name, "'imports' must be an array, or an arrow function returning an array.");
}

function normalizeProviders(name: string, providers: unknown): readonly Provider[] {
  if (providers === undefined) return [];
  if (!Array.isArray(providers)) throw invalid(name, "'providers' must be an array.");
  return Object.freeze([...(providers as Provider[])]);
}

/**
 * Validates `metadata` and returns a definition for `type`. Does not attach
 * it; see {@link setComponentDef}.
 */
export function defineComponent<T>(
  type: Type<T>,
  metadata: ComponentMetadata,
  compiled?: CompiledTemplate<T>,
): ComponentDef<T> {
  const name = type.name || '(anonymous class)';
  // Validated at runtime too: JavaScript callers get no type checking.
  const raw: unknown = metadata;
  if (typeof raw !== 'object' || raw === null) {
    throw invalid(name, 'metadata must be an object.');
  }
  const meta = raw as Record<string, unknown>;
  for (const key of Object.keys(meta)) {
    if (!ALLOWED_KEYS.has(key)) {
      throw invalid(
        name,
        `unknown option '${key}'. Allowed options: ${[...ALLOWED_KEYS].join(', ')}.`,
      );
    }
  }

  let selector: string | null = null;
  let selectors: CssSelector[] = [];
  if (meta['selector'] !== undefined) {
    if (typeof meta['selector'] !== 'string') throw invalid(name, "'selector' must be a string.");
    selector = meta['selector'];
    selectors = parseSelector(selector);
  }

  const encapsulation = meta['encapsulation'] ?? ViewEncapsulation.Emulated;
  if (typeof encapsulation !== 'string' || !ENCAPSULATIONS.has(encapsulation)) {
    throw invalid(name, `'encapsulation' must be one of ${[...ENCAPSULATIONS].join(', ')}.`);
  }

  return Object.freeze({
    version: DEFINITION_VERSION,
    type,
    name,
    selector,
    selectors,
    hostTagName: selectors[0]?.element ?? null,
    template: normalizeTemplate(name, meta),
    styles: normalizeStyles(name, meta),
    encapsulation: encapsulation as ViewEncapsulation,
    imports: normalizeImports(name, meta['imports']),
    providers: normalizeProviders(name, meta['providers']),
    render: compiled?.render ?? null,
    compiledStyles: Object.freeze([...(compiled?.styles ?? [])]),
    scopeId: compiled?.scopeId ?? null,
  });
}

/** Attaches `def` to its class. A class can be defined only once. */
export function setComponentDef(def: ComponentDef): void {
  if (Object.hasOwn(def.type, COMPONENT_DEF)) {
    throw new Error(
      `LIPI-C004: '${def.name}' already has a component definition. Apply @Component only once.`,
    );
  }
  Object.defineProperty(def.type, COMPONENT_DEF, { value: def, enumerable: false });
}

/**
 * Returns the component definition of `type`, or `null`. Only the class's
 * own definition counts: a subclass of a component is not a component unless
 * it is decorated itself.
 */
export function getComponentDef<T>(type: Type<T>): ComponentDef<T> | null {
  return typeof type === 'function' && Object.hasOwn(type, COMPONENT_DEF)
    ? ((type as unknown as Record<symbol, ComponentDef<T>>)[COMPONENT_DEF] ?? null)
    : null;
}

/** Whether `value` is a class decorated with `@Component`. */
export function isComponent(value: unknown): value is Type {
  return typeof value === 'function' && getComponentDef(value as Type) !== null;
}

/** Like {@link getComponentDef} but throws a helpful error for non-components. */
export function requireComponentDef<T>(type: Type<T>): ComponentDef<T> {
  const def = getComponentDef(type);
  if (def === null) {
    const name = typeof type === 'function' ? type.name || '(anonymous class)' : String(type);
    throw new Error(`LIPI-C005: '${name}' is not a component. Add the @Component decorator.`);
  }
  return def;
}

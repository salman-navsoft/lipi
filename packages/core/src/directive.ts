/**
 * `@Directive` and `@Pipe`: definitions read by the runtime (and, statically,
 * by the compiler).
 */
import type { Provider } from '@lipi-js/di';
import type { Type } from './metadata.js';
import { parseSelector, type CssSelector } from './selector.js';

export const DIRECTIVE_DEF: unique symbol = Symbol.for('lipi.directiveDef') as never;
export const PIPE_DEF: unique symbol = Symbol.for('lipi.pipeDef') as never;

/** Metadata passed to the `@Directive` decorator. */
export interface DirectiveMetadata {
  /** Attribute or element selector, e.g. `'[appHighlight]'`. */
  selector: string;
  /** Services of the directive's element injector. */
  providers?: readonly Provider[];
  /** Name for template references: `#h="highlight"`. */
  exportAs?: string;
}

export interface DirectiveDef<T = unknown> {
  readonly type: Type<T>;
  readonly name: string;
  readonly selector: string;
  readonly selectors: readonly CssSelector[];
  readonly providers: readonly Provider[];
  readonly exportAs: string | null;
}

/** Metadata passed to the `@Pipe` decorator. */
export interface PipeMetadata {
  /** Name used in templates: `{{ value | name }}`. */
  name: string;
  /**
   * Pure pipes (default) re-run only when their input or arguments change
   * (compared with Object.is) and do not track signals; impure pipes run on
   * every evaluation.
   */
  pure?: boolean;
}

export interface PipeDef<T = unknown> {
  readonly type: Type<T>;
  readonly name: string;
  readonly className: string;
  readonly pure: boolean;
}

/** Implemented by pipe classes. */
export interface PipeTransform {
  transform(value: unknown, ...args: unknown[]): unknown;
}

function assertStandard(decorator: string, context: unknown): void {
  if (typeof context !== 'object' || (context as { kind?: unknown } | null)?.kind !== 'class') {
    throw new Error(
      `LIPI-C001: ${decorator} must be applied to a class using standard decorators. Remove 'experimentalDecorators' from your tsconfig.`,
    );
  }
}

const NAME = /^[A-Za-z_$][\w$]*$/;

export function defineDirective<T>(type: Type<T>, metadata: DirectiveMetadata): DirectiveDef<T> {
  const name = type.name || '(anonymous class)';
  const raw: unknown = metadata;
  if (
    typeof raw !== 'object' ||
    raw === null ||
    typeof (raw as { selector?: unknown }).selector !== 'string'
  ) {
    throw new Error(
      `LIPI-C003: Invalid @Directive metadata on '${name}': 'selector' must be a string.`,
    );
  }
  for (const key of Object.keys(raw)) {
    if (!['selector', 'providers', 'exportAs'].includes(key)) {
      throw new Error(
        `LIPI-C003: Invalid @Directive metadata on '${name}': unknown option '${key}'.`,
      );
    }
  }
  if (metadata.providers !== undefined && !Array.isArray(metadata.providers)) {
    throw new Error(
      `LIPI-C003: Invalid @Directive metadata on '${name}': 'providers' must be an array.`,
    );
  }
  if (metadata.exportAs !== undefined && !NAME.test(metadata.exportAs)) {
    throw new Error(
      `LIPI-C003: Invalid @Directive metadata on '${name}': 'exportAs' must be an identifier.`,
    );
  }
  return Object.freeze({
    type,
    name,
    selector: metadata.selector,
    selectors: parseSelector(metadata.selector),
    providers: Object.freeze((metadata.providers ?? []).slice()),
    exportAs: metadata.exportAs ?? null,
  });
}

export function definePipe<T>(type: Type<T>, metadata: PipeMetadata): PipeDef<T> {
  const className = type.name || '(anonymous class)';
  const raw: unknown = metadata;
  if (
    typeof raw !== 'object' ||
    raw === null ||
    typeof (raw as { name?: unknown }).name !== 'string' ||
    !NAME.test(metadata.name)
  ) {
    throw new Error(
      `LIPI-C003: Invalid @Pipe metadata on '${className}': 'name' must be an identifier.`,
    );
  }
  if (typeof (type.prototype as { transform?: unknown }).transform !== 'function') {
    throw new Error(`LIPI-C003: Pipe '${className}' must implement transform(value, ...args).`);
  }
  return Object.freeze({ type, name: metadata.name, className, pure: metadata.pure ?? true });
}

function attach(type: object, key: symbol, def: unknown, kind: string, name: string): void {
  if (Object.hasOwn(type, key)) {
    throw new Error(
      `LIPI-C004: '${name}' already has a ${kind} definition. Apply the decorator only once.`,
    );
  }
  Object.defineProperty(type, key, { value: def, enumerable: false });
}

export function setDirectiveDef(def: DirectiveDef): void {
  attach(def.type, DIRECTIVE_DEF, def, 'directive', def.name);
}

export function setPipeDef(def: PipeDef): void {
  attach(def.type, PIPE_DEF, def, 'pipe', def.className);
}

/**
 * Marks a class as a directive: behavior attached to elements matching
 * `selector` in templates that import it.
 *
 * ```ts
 * @Directive({ selector: '[appHighlight]' })
 * export class Highlight {
 *   color = input('yellow', { alias: 'appHighlight' });
 *   private el = inject(ElementRef);
 *   constructor() {
 *     effect(() => (this.el.nativeElement.style.background = this.color()));
 *   }
 * }
 * ```
 */
export function Directive(metadata: DirectiveMetadata) {
  return <T extends new (...args: never[]) => unknown>(
    target: T,
    context: ClassDecoratorContext<T>,
  ): void => {
    assertStandard('@Directive', context);
    setDirectiveDef(defineDirective(target as never, metadata));
  };
}

/** Marks a class as a pipe: `{{ value | name:arg }}`. */
export function Pipe(metadata: PipeMetadata) {
  return <T extends new (...args: never[]) => unknown>(
    target: T,
    context: ClassDecoratorContext<T>,
  ): void => {
    assertStandard('@Pipe', context);
    setPipeDef(definePipe(target as never, metadata));
  };
}

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- typed accessor
function own<D>(type: unknown, key: symbol): D | null {
  return typeof type === 'function' && Object.hasOwn(type, key)
    ? ((type as unknown as Record<symbol, D>)[key] ?? null)
    : null;
}

export function getDirectiveDef<T>(type: Type<T>): DirectiveDef<T> | null {
  return own<DirectiveDef<T>>(type, DIRECTIVE_DEF);
}

export function getPipeDef<T>(type: Type<T>): PipeDef<T> | null {
  return own<PipeDef<T>>(type, PIPE_DEF);
}

export function requireDirectiveDef<T>(type: Type<T>): DirectiveDef<T> {
  const def = getDirectiveDef(type);
  if (def === null)
    throw new Error(`LIPI-C005: '${type.name}' is not a directive. Add the @Directive decorator.`);
  return def;
}

export function requirePipeDef<T>(type: Type<T>): PipeDef<T> {
  const def = getPipeDef(type);
  if (def === null)
    throw new Error(`LIPI-C005: '${type.name}' is not a pipe. Add the @Pipe decorator.`);
  return def;
}

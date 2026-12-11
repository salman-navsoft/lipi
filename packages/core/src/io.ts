/**
 * Component inputs and outputs, declared with functions in field
 * initializers (ADR-004):
 *
 * ```ts
 * class UserCard {
 *   user = input.required<User>();
 *   compact = input(false, { transform: booleanAttribute });
 *   expanded = model(false);           // input `expanded` + output `expandedChange`
 *   selected = output<User>();
 * }
 * ```
 *
 * They only work while LIPI is creating the component, because the framework
 * must find out which fields they were assigned to.
 */
import { signal, untracked, type Signal, type WritableSignal } from '@lipi-js/reactivity';
import { SIGNAL } from '@lipi-js/reactivity/internal';

// ---------------------------------------------------------------------------
// Construction context
// ---------------------------------------------------------------------------

/** Collects inputs/outputs created while a component instance is being constructed. */
export interface ConstructionContext {
  readonly componentName: string;
  readonly inputs: InputNode[];
  readonly outputs: OutputNode[];
}

let constructing: ConstructionContext | null = null;

export function runInConstructionContext<T>(ctx: ConstructionContext, fn: () => T): T {
  const prev = constructing;
  constructing = ctx;
  try {
    return fn();
  } finally {
    constructing = prev;
  }
}

function requireContext(api: string): ConstructionContext {
  if (constructing === null) {
    throw new Error(
      `LIPI-C010: ${api} can only be used in a field initializer of a component class while LIPI creates the component. Do not call it in functions, services, or when constructing a component with 'new'.`,
    );
  }
  return constructing;
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

const UNSET: unique symbol = Symbol('lipi.unset');
/** Brand linking an input/model signal to its internal node. */
export const INPUT: unique symbol = Symbol('lipi.input');
/** Brand linking an output (or model) to its internal node. */
export const OUTPUT: unique symbol = Symbol('lipi.output');

/** Internal state of an input or model. */
export interface InputNode<T = unknown, TransformT = T> {
  readonly isModel: boolean;
  readonly required: boolean;
  readonly alias: string | undefined;
  readonly transform: ((value: TransformT) => T) | undefined;
  readonly state: WritableSignal<T | typeof UNSET>;
  /** For models: the output node of the `<name>Change` event. */
  readonly changeOutput: OutputNode<T> | null;
  /** Name of the component class being constructed when the input was created. */
  readonly componentName: string;
  /** Set once the field the input was assigned to is known. */
  fieldName: string | undefined;
}

/** A signal input whose bound values are converted by a `transform` function. */
export interface InputSignalWithTransform<T, TransformT> extends Signal<T> {
  /** @internal */
  readonly [INPUT]: InputNode<T, TransformT>;
}

/** A read-only signal whose value is set by the parent component. */
export type InputSignal<T> = InputSignalWithTransform<T, T>;

/** Options for `input()`, `input.required()`, `model()` and `model.required()`. */
export interface InputOptions {
  /** Public name used in templates, if different from the field name. */
  alias?: string;
  debugName?: string;
}

/** Options for `input()` and `input.required()` with a `transform` function. */
export interface InputOptionsWithTransform<T, TransformT> extends InputOptions {
  /** Converts bound values, e.g. `'' | 'true' | boolean` to `boolean`. */
  transform: (value: TransformT) => T;
}

/** Takes `unknown` because JavaScript callers can pass anything. */
function validateAlias(alias: unknown): void {
  if (alias !== undefined && (typeof alias !== 'string' || !/^[A-Za-z_$][\w$.-]*$/.test(alias))) {
    const shown = typeof alias === 'string' ? JSON.stringify(alias) : `of type ${typeof alias}`;
    throw new Error(`LIPI-C018: Invalid input/output alias ${shown}. Aliases must be identifiers.`);
  }
}

function createInputNode<T, TransformT>(
  api: string,
  initial: T | typeof UNSET,
  required: boolean,
  options: Partial<InputOptionsWithTransform<T, TransformT>> | undefined,
  isModel: boolean,
): InputNode<T, TransformT> {
  const ctx = requireContext(api);
  validateAlias(options?.alias);
  const node: InputNode<T, TransformT> = {
    isModel,
    required,
    alias: options?.alias,
    transform: options?.transform,
    state: signal<T | typeof UNSET>(
      initial,
      options?.debugName ? { debugName: options.debugName } : {},
    ),
    changeOutput: isModel ? createOutputNode<T>() : null,
    componentName: ctx.componentName,
    fieldName: undefined,
  };
  ctx.inputs.push(node as InputNode);
  return node;
}

function readInput<T>(node: InputNode<T, never>): T {
  const value = node.state();
  if (value === UNSET) {
    // Only reachable during construction: afterwards, LIPI-C014 guarantees
    // that every required input has a value. The field name is not known yet.
    throw new Error(
      `LIPI-C011: A required input of '${node.componentName}' was read before a value was set. Read required inputs in ngOnInit or later, not in the constructor or field initializers.`,
    );
  }
  return value;
}

function brand<T extends object>(fn: T, node: InputNode<never, never>): T {
  Object.defineProperty(fn, SIGNAL, {
    value: (node.state as unknown as Record<symbol, unknown>)[SIGNAL],
  });
  Object.defineProperty(fn, INPUT, { value: node });
  return fn;
}

function inputFn<T>(): InputSignal<T | undefined>;
function inputFn<T>(initialValue: T, options?: InputOptions): InputSignal<T>;
function inputFn<T, TransformT>(
  initialValue: T,
  options: InputOptionsWithTransform<T, TransformT>,
): InputSignalWithTransform<T, TransformT>;
function inputFn<T, TransformT>(
  initialValue?: T,
  options?: Partial<InputOptionsWithTransform<T, TransformT>>,
): InputSignalWithTransform<T, TransformT> {
  const node = createInputNode<T, TransformT>('input()', initialValue as T, false, options, false);
  return brand(() => readInput(node as InputNode<T, never>), node as never) as never;
}

function requiredInput<T>(options?: InputOptions): InputSignal<T>;
function requiredInput<T, TransformT>(
  options: InputOptionsWithTransform<T, TransformT>,
): InputSignalWithTransform<T, TransformT>;
function requiredInput<T, TransformT>(
  options?: Partial<InputOptionsWithTransform<T, TransformT>>,
): InputSignalWithTransform<T, TransformT> {
  const node = createInputNode<T, TransformT>('input.required()', UNSET, true, options, false);
  return brand(() => readInput(node as InputNode<T, never>), node as never) as never;
}

/**
 * Declares a component input. Read it like a signal: `this.user()`.
 *
 * - `input<T>()`: optional, `undefined` until bound.
 * - `input(initialValue, { alias?, transform? })`: optional with a default.
 * - `input.required<T>({ alias?, transform? })`: must be bound by the parent.
 */
export const input: typeof inputFn & { required: typeof requiredInput } = Object.assign(inputFn, {
  required: requiredInput,
});

// ---------------------------------------------------------------------------
// Outputs
// ---------------------------------------------------------------------------

/** Handle returned by `subscribe`. */
export interface OutputSubscription {
  unsubscribe(): void;
}

/** Internal state of an output. */
export interface OutputNode<T = unknown> {
  readonly alias: string | undefined;
  listeners: ((value: T) => void)[];
  destroyed: boolean;
  fieldName: string | undefined;
}

/** An event the component emits to its parent. */
export interface OutputEmitterRef<T> {
  /** Calls every listener with `value`. A no-op once the component is destroyed. */
  emit(value: T): void;
  /** Listens to the output. Listeners are removed when the component is destroyed. */
  subscribe(listener: (value: T) => void): OutputSubscription;
  /** @internal */
  readonly [OUTPUT]: OutputNode<T>;
}

/** Options for `output()`. */
export interface OutputOptions {
  /** Public event name used in templates, if different from the field name. */
  alias?: string;
}

function createOutputNode<T>(alias?: string): OutputNode<T> {
  return { alias, listeners: [], destroyed: false, fieldName: undefined };
}

/** Calls listeners untracked; every listener runs even if one throws. */
export function emitOutput<T>(node: OutputNode<T>, value: T): void {
  if (node.destroyed || node.listeners.length === 0) return;
  const errors: unknown[] = [];
  untracked(() => {
    for (const listener of [...node.listeners]) {
      try {
        listener(value);
      } catch (error) {
        errors.push(error);
      }
    }
  });
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) {
    throw new AggregateError(errors, `LIPI-C019: ${errors.length} output listeners threw.`);
  }
}

export function subscribeOutput<T>(
  node: OutputNode<T>,
  listener: (value: T) => void,
): OutputSubscription {
  if (node.destroyed) {
    throw new Error(
      `LIPI-C020: Cannot subscribe to output '${node.alias ?? node.fieldName ?? '(unknown)'}' of a destroyed component.`,
    );
  }
  node.listeners.push(listener);
  return {
    unsubscribe: () => {
      const i = node.listeners.indexOf(listener);
      if (i !== -1) node.listeners.splice(i, 1);
    },
  };
}

export function destroyOutput(node: OutputNode): void {
  node.destroyed = true;
  node.listeners = [];
}

/**
 * Declares a component output.
 *
 * ```ts
 * selected = output<User>();
 * this.selected.emit(user);
 * ```
 */
export function output<T = void>(options?: OutputOptions): OutputEmitterRef<T> {
  const ctx = requireContext('output()');
  validateAlias(options?.alias);
  const node = createOutputNode<T>(options?.alias);
  ctx.outputs.push(node as OutputNode);
  return {
    emit: (value: T) => {
      emitOutput(node, value);
    },
    subscribe: (listener) => subscribeOutput(node, listener),
    [OUTPUT]: node,
  };
}

// ---------------------------------------------------------------------------
// Models (two-way binding)
// ---------------------------------------------------------------------------

/**
 * A writable input. Writes made by the component (`set`/`update`) are
 * emitted as the `<name>Change` output, which is what `[(name)]` binds to.
 */
export interface ModelSignal<T> extends WritableSignal<T> {
  /** @internal */
  readonly [INPUT]: InputNode<T, T>;
  /** Listens to changes made by the component itself. */
  subscribe(listener: (value: T) => void): OutputSubscription;
}

function modelFn<T>(): ModelSignal<T | undefined>;
function modelFn<T>(initialValue: T, options?: InputOptions): ModelSignal<T>;
function modelFn<T>(initialValue?: T, options?: InputOptions): ModelSignal<T> {
  return createModel<T>('model()', initialValue as T, false, options);
}

function requiredModel<T>(options?: InputOptions): ModelSignal<T> {
  return createModel<T>('model.required()', UNSET, true, options);
}

function createModel<T>(
  api: string,
  initial: T | typeof UNSET,
  required: boolean,
  options: InputOptions | undefined,
): ModelSignal<T> {
  const node = createInputNode<T, T>(api, initial, required, options, true);
  const changes = node.changeOutput as OutputNode<T>;
  const getter = brand(
    () => readInput(node as InputNode<T, never>),
    node as never,
  ) as ModelSignal<T>;

  getter.set = (value: T) => {
    const previous = untracked(node.state);
    node.state.set(value);
    if (!Object.is(previous, value)) emitOutput(changes, value);
  };
  getter.update = (updateFn: (value: T) => T) => {
    getter.set(updateFn(untracked(() => readInput(node as InputNode<T, never>))));
  };
  let readonlyView: Signal<T> | undefined;
  getter.asReadonly = () =>
    (readonlyView ??= brand(() => getter(), node as never) as unknown as Signal<T>);
  getter.subscribe = (listener) => subscribeOutput(changes, listener);
  return getter;
}

/**
 * Declares a two-way bindable input (`[(value)]="field"`).
 *
 * ```ts
 * checked = model(false);
 * toggle() { this.checked.update((v) => !v); } // emits checkedChange
 * ```
 */
export const model: typeof modelFn & { required: typeof requiredModel } = Object.assign(modelFn, {
  required: requiredModel,
});

// ---------------------------------------------------------------------------
// Framework-side helpers
// ---------------------------------------------------------------------------

export function getInputNode(value: unknown): InputNode | null {
  return typeof value === 'function' && INPUT in value
    ? ((value as unknown as Record<symbol, InputNode>)[INPUT] ?? null)
    : null;
}

export function getOutputNode(value: unknown): OutputNode | null {
  return typeof value === 'object' && value !== null && OUTPUT in value
    ? ((value as Record<symbol, OutputNode>)[OUTPUT] ?? null)
    : null;
}

/** Whether a value has been set on the input (always true for inputs with defaults). */
export function hasInputValue(node: InputNode): boolean {
  return untracked(node.state) !== UNSET;
}

/** Current value without tracking; `undefined` for unset required inputs. */
export function peekInput(node: InputNode): unknown {
  const value = untracked(node.state);
  return value === UNSET ? undefined : value;
}

/** Sets an input from the parent (applies `transform`; models do not emit). */
export function writeInput(node: InputNode, rawValue: unknown): void {
  const value = node.transform ? node.transform(rawValue) : rawValue;
  node.state.set(value);
}

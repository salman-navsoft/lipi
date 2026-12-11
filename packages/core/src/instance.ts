/**
 * Component instance creation and lifecycle driving. DOM-independent: the
 * runtime (STEP 5) builds views on top of a {@link ComponentHandle}.
 */
import {
  createEnvironmentInjector,
  Injector,
  runInInjectionContext,
  type Provider,
} from '@lipi-js/di';
import { requireDirectiveDef } from './directive.js';
import { batch, signal, untracked, type Signal } from '@lipi-js/reactivity';
import {
  addDisposeHook,
  createOwner,
  disposeOwner,
  getActiveOwner,
  runWithOwner,
  type Owner,
} from '@lipi-js/reactivity/internal';
import { requireComponentDef } from './definition.js';
import {
  destroyOutput,
  getInputNode,
  getOutputNode,
  hasInputValue,
  peekInput,
  runInConstructionContext,
  subscribeOutput,
  writeInput,
  type ConstructionContext,
  type InputNode,
  type OutputNode,
  type OutputSubscription,
} from './io.js';
import type { SimpleChange, SimpleChanges } from './lifecycle.js';
import type { Type } from './metadata.js';

/** The parts of a component/directive definition instance creation uses. */
export interface InstanceDef {
  readonly name: string;
  readonly providers: readonly Provider[];
}

export interface CreateComponentOptions {
  /** Extra providers for the instance's own injector (e.g. ElementRef). */
  providers?: readonly Provider[];
  /** Output listeners by public name, subscribed before inputs are applied. */
  listeners?: Readonly<Record<string, (value: unknown) => void>>;
  /** Initial input values, keyed by public input name. */
  inputs?: Readonly<Record<string, unknown>>;
  /** Owner scope the component belongs to. Defaults to the active owner. */
  parentOwner?: Owner | null;
  /**
   * Parent of the component's injector: the parent component's injector or
   * the application injector. Without one, the component gets its own root
   * injector (destroyed with it), so `providedIn: 'root'` services work.
   */
  injector?: Injector | null;
}

/** A live component instance and the operations the runtime performs on it. */
export interface ComponentHandle<T> {
  readonly instance: T;
  /** The component's or directive's definition (name and providers). */
  readonly def: InstanceDef;
  /** Owns every effect created by the component's constructor and hooks. */
  readonly owner: Owner;
  /** The component's node injector (its `providers`, then its parents'). */
  readonly injector: Injector;
  /**
   * Bumped by {@link markForCheck}; template bindings that read plain fields
   * also read it, so they re-evaluate (ADR-006).
   */
  readonly refresh: Signal<number>;
  /** Re-evaluates bindings that read plain (non-signal) fields. */
  markForCheck(): void;
  readonly destroyed: boolean;
  /** Public input names. */
  readonly inputNames: readonly string[];
  /** Public output names (including `<model>Change`). */
  readonly outputNames: readonly string[];
  /** Sets one input; calls `ngOnChanges` if its value changed. */
  setInput(name: string, value: unknown): void;
  /** Sets several inputs at once; at most one `ngOnChanges` call. */
  setInputs(values: Readonly<Record<string, unknown>>): void;
  /** Listens to an output by public name. Removed automatically on destroy. */
  subscribe(outputName: string, listener: (value: unknown) => void): OutputSubscription;
  /** Called by the runtime once the view is in the DOM; runs `ngAfterViewInit` once. */
  afterViewInit(): void;
  /**
   * Runs `ngOnDestroy`, then disposes outputs and every owned effect.
   * Idempotent. Also happens automatically when the parent owner is disposed.
   */
  destroy(): void;
}

interface Hooks {
  ngOnChanges?: (changes: SimpleChanges) => void;
  ngOnInit?: () => void;
  ngAfterViewInit?: () => void;
  ngOnDestroy?: () => void;
}

/** Live component instances → their markForCheck function. */
const liveComponents = new WeakMap<object, () => void>();

/**
 * Re-evaluates the template bindings of `component` that read plain
 * (non-signal) fields. Needed after changing such fields outside a template
 * event handler, e.g. in a `setTimeout` or after `fetch` (ADR-006). Signals
 * never need it.
 */
export function markForCheck(component: object): void {
  const mark = liveComponents.get(component);
  if (mark === undefined) {
    throw new Error(
      'LIPI-C021: markForCheck() was called with an object that is not a live LIPI component instance.',
    );
  }
  mark();
}

function callHook(owner: Owner, fn: () => void): void {
  runWithOwner(owner, () => {
    untracked(fn);
  });
}

/** Maps the inputs/outputs created during construction to their fields. */
function discoverMembers(
  def: InstanceDef,
  instance: object,
  ctx: ConstructionContext,
): { inputs: Map<string, InputNode>; outputs: Map<string, OutputNode> } {
  const created = new Set<unknown>([...ctx.inputs, ...ctx.outputs]);
  const found = new Set<unknown>();
  const inputs = new Map<string, InputNode>();
  const outputs = new Map<string, OutputNode>();

  const claim = <N>(map: Map<string, N>, kind: string, name: string, node: N): void => {
    if (map.has(name)) {
      throw new Error(`LIPI-C015: '${def.name}' declares more than one ${kind} named '${name}'.`);
    }
    map.set(name, node);
  };

  for (const field of Object.keys(instance)) {
    const value: unknown = (instance as Record<string, unknown>)[field];
    const inputNode = getInputNode(value);
    if (inputNode !== null && created.has(inputNode) && !found.has(inputNode)) {
      found.add(inputNode);
      inputNode.fieldName = field;
      const publicName = inputNode.alias ?? field;
      claim(inputs, 'input', publicName, inputNode);
      if (inputNode.changeOutput !== null) {
        inputNode.changeOutput.fieldName = field;
        claim(outputs, 'output', `${publicName}Change`, inputNode.changeOutput);
      }
      continue;
    }
    const outputNode = getOutputNode(value);
    if (outputNode !== null && created.has(outputNode) && !found.has(outputNode)) {
      found.add(outputNode);
      outputNode.fieldName = field;
      claim(outputs, 'output', outputNode.alias ?? field, outputNode);
    }
  }

  if (found.size !== created.size) {
    throw new Error(
      `LIPI-C012: '${def.name}' created ${created.size - found.size} input()/output()/model() value(s) that are not assigned directly to a class field. Assign each one to its own field, e.g. 'name = input<string>()'.`,
    );
  }
  return { inputs, outputs };
}

/**
 * Creates an instance of the component class `type`:
 * construct (in an owner scope) → discover inputs/outputs → set initial
 * inputs → check required inputs → `ngOnChanges` → `ngOnInit`.
 *
 * If any of these steps throws, everything created so far is disposed and the
 * error is rethrown.
 */
export function createComponentInstance<T extends object>(
  type: Type<T>,
  options: CreateComponentOptions = {},
): ComponentHandle<T> {
  return instantiate(requireComponentDef(type), type, options);
}

/**
 * Creates a directive instance; same lifecycle as components (inputs,
 * outputs, hooks, injector), without a template.
 */
export function createDirectiveInstance<T extends object>(
  type: Type<T>,
  options: CreateComponentOptions = {},
): ComponentHandle<T> {
  const def = requireDirectiveDef(type);
  // With an element injector, the directive's providers live there
  // (registered by the runtime), and the element counts as "self".
  return options.injector
    ? instantiate({ ...def, providers: [] }, type, options, true)
    : instantiate(def, type, options);
}

function instantiate<T extends object>(
  def: InstanceDef,
  type: Type<T>,
  options: CreateComponentOptions,
  mergeWithParent = false,
): ComponentHandle<T> {
  const owner = createOwner(
    options.parentOwner === undefined ? getActiveOwner() : options.parentOwner,
  );
  const ctx: ConstructionContext = { componentName: def.name, inputs: [], outputs: [] };

  const ownRoot = options.injector ? null : createEnvironmentInjector([], null, { isRoot: true });
  let injector: Injector;
  try {
    injector = new Injector(def.providers, options.injector ?? ownRoot, {
      kind: 'node',
      name: def.name,
      mergeWithParent,
    });
  } catch (error) {
    disposeOwner(owner);
    throw error;
  }
  const destroyInjectors = (): void => {
    try {
      injector.destroy();
    } finally {
      ownRoot?.destroy();
    }
  };

  let instance: T;
  let inputs: Map<string, InputNode>;
  let outputs: Map<string, OutputNode>;
  try {
    instance = runInConstructionContext(ctx, () =>
      runWithOwner(owner, () =>
        runInInjectionContext(injector, () =>
          untracked(() => new (type as unknown as new () => T)()),
        ),
      ),
    );
    ({ inputs, outputs } = discoverMembers(def, instance, ctx));
    // Subscribe parent listeners before inputs and ngOnInit run, so nothing
    // emitted during initialization is lost.
    for (const [name, listener] of Object.entries(options.listeners ?? {})) {
      const node = outputs.get(name);
      if (node === undefined) {
        throw new Error(
          `LIPI-C013: '${def.name}' has no output named '${name}'. Available outputs: ${[...outputs.keys()].join(', ') || 'none'}.`,
        );
      }
      subscribeOutput(node, listener);
    }
  } catch (error) {
    for (const node of ctx.outputs) destroyOutput(node);
    try {
      disposeOwner(owner);
    } finally {
      destroyInjectors();
    }
    throw error;
  }

  const hooks = instance as T & Hooks;
  const refresh = signal(0);
  const markForCheck = (): void => {
    refresh.update((n) => n + 1);
  };
  liveComponents.set(instance, markForCheck);
  const boundOnce = new Set<InputNode>();
  let viewInitialized = false;
  let destroyed = false;

  const assertAlive = (operation: string): void => {
    if (destroyed) {
      throw new Error(`LIPI-C016: Cannot ${operation} on '${def.name}' after it was destroyed.`);
    }
  };

  /** Applies inputs; returns the resulting changes (empty if nothing changed). */
  const applyInputs = (values: Readonly<Record<string, unknown>>): SimpleChanges => {
    const entries = Object.entries(values);
    for (const [name] of entries) {
      if (!inputs.has(name)) {
        const available = [...inputs.keys()];
        throw new Error(
          `LIPI-C013: '${def.name}' has no input named '${name}'. ${available.length ? `Available inputs: ${available.join(', ')}.` : 'It declares no inputs.'}`,
        );
      }
    }
    const changes: Record<string, SimpleChange> = {};
    batch(() => {
      for (const [name, raw] of entries) {
        const node = inputs.get(name) as InputNode;
        const firstChange = !boundOnce.has(node);
        const previous = peekInput(node);
        writeInput(node, raw);
        boundOnce.add(node);
        const current = peekInput(node);
        if (firstChange || !Object.is(previous, current)) {
          changes[node.fieldName as string] = {
            previousValue: firstChange ? undefined : previous,
            currentValue: current,
            firstChange,
          };
        }
      }
    });
    return changes;
  };

  const notifyChanges = (changes: SimpleChanges): void => {
    if (typeof hooks.ngOnChanges === 'function' && Object.keys(changes).length > 0) {
      callHook(owner, () => hooks.ngOnChanges?.(changes));
    }
  };

  const disposeAll = (): void => {
    liveComponents.delete(instance);
    for (const node of outputs.values()) destroyOutput(node);
    try {
      disposeOwner(owner);
    } finally {
      destroyInjectors();
    }
  };

  try {
    const initialChanges = applyInputs(options.inputs ?? {});
    const missing = [...inputs].filter(([, node]) => node.required && !hasInputValue(node));
    if (missing.length > 0) {
      throw new Error(
        `LIPI-C014: '${def.name}' requires input${missing.length > 1 ? 's' : ''} ${missing.map(([name]) => `'${name}'`).join(', ')}, but no value was provided.`,
      );
    }
    notifyChanges(initialChanges);
    if (typeof hooks.ngOnInit === 'function') callHook(owner, () => hooks.ngOnInit?.());
  } catch (error) {
    disposeAll();
    throw error;
  }

  // From here on, disposing the owner — directly via destroy() or through a
  // parent view — first destroys its view (child components, bindings and
  // effects), then runs ngOnDestroy, then disposes outputs, DestroyRef
  // callbacks and the services the component provides.
  addDisposeHook(owner, () => {
    destroyed = true;
    liveComponents.delete(instance);
    try {
      if (typeof hooks.ngOnDestroy === 'function') untracked(() => hooks.ngOnDestroy?.());
    } finally {
      for (const node of outputs.values()) destroyOutput(node);
      destroyInjectors();
    }
  });

  const handle: ComponentHandle<T> = {
    instance,
    def,
    owner,
    injector,
    get destroyed() {
      return destroyed;
    },
    inputNames: Object.freeze([...inputs.keys()]),
    outputNames: Object.freeze([...outputs.keys()]),
    refresh: refresh.asReadonly(),
    markForCheck,
    setInputs(values) {
      assertAlive('set inputs');
      const changes = applyInputs(values);
      notifyChanges(changes);
      // ngOnChanges may have updated plain fields.
      if (Object.keys(changes).length > 0) markForCheck();
    },
    setInput(name, value) {
      handle.setInputs({ [name]: value });
    },
    subscribe(outputName, listener) {
      assertAlive('subscribe to outputs');
      const node = outputs.get(outputName);
      if (node === undefined) {
        const available = [...outputs.keys()];
        throw new Error(
          `LIPI-C013: '${def.name}' has no output named '${outputName}'. ${available.length ? `Available outputs: ${available.join(', ')}.` : 'It declares no outputs.'}`,
        );
      }
      return subscribeOutput(node, listener);
    },
    afterViewInit() {
      assertAlive('run afterViewInit');
      if (viewInitialized) {
        throw new Error(`LIPI-C017: afterViewInit was already called for '${def.name}'.`);
      }
      viewInitialized = true;
      if (typeof hooks.ngAfterViewInit === 'function') {
        callHook(owner, () => hooks.ngAfterViewInit?.());
      }
    },
    destroy() {
      disposeOwner(owner);
    },
  };
  return handle;
}

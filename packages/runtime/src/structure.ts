/**
 * Templates, view containers, directives, pipes and content projection.
 */
import {
  ElementRef,
  EmbeddedViewRef,
  Injector,
  TemplateRef,
  ViewContainerRef,
  type Provider,
  type Type,
} from '@lipi-js/core';
import {
  createDirectiveInstance,
  HOST_COMPONENT,
  requireDirectiveDef,
  requirePipeDef,
  type ComponentHandle,
  type RenderContext,
} from '@lipi-js/core/internal';
import {
  batch,
  effect,
  runInInjectionContext,
  signal,
  untracked,
  type WritableSignal,
} from '@lipi-js/core';
import { addCleanup, getActiveOwner, runWithOwner, type Owner } from '@lipi-js/reactivity/internal';
import {
  anchorParent,
  destroyView,
  detachView,
  insertView,
  renderView,
  type View,
} from './view.js';
import type { ComponentRef } from './component.js';
import { recordProjectionSlot, recordViewStart, setNextPlace } from './hydration.js';

// ---------------------------------------------------------------------------
// Reactive contexts
// ---------------------------------------------------------------------------

/**
 * An object whose properties are signals: reading a property in a binding
 * tracks it; assigning it updates those bindings.
 */
export function reactiveContext<C extends object>(initial: C): C {
  const signals = new Map<PropertyKey, WritableSignal<unknown>>();
  const slot = (key: PropertyKey): WritableSignal<unknown> => {
    let s = signals.get(key);
    if (s === undefined) signals.set(key, (s = signal<unknown>(undefined)));
    return s;
  };
  for (const [k, v] of Object.entries(initial)) slot(k).set(v);
  return new Proxy({} as C, {
    get: (_, key) => slot(key)(),
    set: (_, key, value) => {
      slot(key).set(value);
      return true;
    },
    has: (_, key) => signals.has(key),
    ownKeys: () => [...signals.keys()].filter((k): k is string | symbol => typeof k !== 'number'),
    getOwnPropertyDescriptor: (_, key) =>
      signals.has(key)
        ? { configurable: true, enumerable: true, writable: true, value: untracked(slot(key)) }
        : undefined,
  });
}

// ---------------------------------------------------------------------------
// Embedded views, templates, containers
// ---------------------------------------------------------------------------

class EmbeddedViewRefImpl<C> extends EmbeddedViewRef<C> {
  readonly view: View;
  readonly context: C;
  private destroyedFlag = false;

  constructor(view: View, context: C) {
    super();
    this.view = view;
    this.context = context;
  }

  get rootNodes(): Node[] {
    const nodes: Node[] = [];
    if (this.view.pending !== null && this.view.pending.nodeType === 11)
      return [...this.view.pending.childNodes];
    for (let n: Node | null = this.view.first; n !== null; n = n.nextSibling) {
      nodes.push(n);
      if (n === this.view.last) break;
    }
    return nodes;
  }

  get destroyed(): boolean {
    return this.destroyedFlag;
  }

  destroy(): void {
    if (this.destroyedFlag) return;
    this.destroyedFlag = true;
    destroyView(this.view);
  }
}

class TemplateRefImpl<C extends object> extends TemplateRef<C> {
  private readonly render: (context: C) => unknown;
  private readonly owner: Owner | null;

  constructor(render: (context: C) => unknown, owner: Owner | null) {
    super();
    this.render = render;
    this.owner = owner;
  }

  createEmbeddedView(context?: C): EmbeddedViewRef<C> {
    const ctx = reactiveContext((context ?? {}) as C);
    const view = renderView(this.owner, () => this.render(ctx), 'An <ng-template>');
    return new EmbeddedViewRefImpl(view, ctx);
  }
}

/**
 * Instruction: a TemplateRef for an `<ng-template>`'s content. Its views
 * belong to the declaring scope (destroyed with it unless removed earlier).
 */
export function templateRef<C extends object>(render: (context: C) => unknown): TemplateRef<C> {
  return new TemplateRefImpl(render, getActiveOwner());
}

function asImpl(view: EmbeddedViewRef<unknown>): EmbeddedViewRefImpl<unknown> {
  if (!(view instanceof EmbeddedViewRefImpl))
    throw new Error(
      'LIPI-R106: This view was not created from a LIPI TemplateRef, so a ViewContainerRef cannot hold it. Create views with viewContainer.createEmbeddedView(templateRef).',
    );
  return view;
}

class ViewContainerRefImpl extends ViewContainerRef {
  private readonly anchor: Node;
  private readonly views: EmbeddedViewRefImpl<unknown>[] = [];

  constructor(anchor: Node) {
    super();
    this.anchor = anchor;
    const owner = getActiveOwner();
    if (owner !== null)
      addCleanup(owner, () => {
        this.clear();
      });
  }

  get length(): number {
    return this.views.length;
  }

  private place(view: EmbeddedViewRefImpl<unknown>, index: number): void {
    const ref = this.views[index]?.view.first ?? this.anchor;
    insertView(view.view, anchorParent(this.anchor), ref);
    this.views.splice(index, 0, view);
  }

  private clamp(index: number | undefined, max: number): number {
    return index === undefined ? max : Math.max(0, Math.min(index, max));
  }

  createEmbeddedView<C>(
    templateRef: TemplateRef<C>,
    context?: C,
    index?: number,
  ): EmbeddedViewRef<C> {
    // Hydration: the view's server nodes are before this container's anchor.
    setNextPlace({ kind: 'anchor', anchor: this.anchor });
    let view: EmbeddedViewRef<C>;
    try {
      view = templateRef.createEmbeddedView(context);
    } finally {
      setNextPlace(null);
    }
    const impl = asImpl(view);
    recordViewStart(impl.view.first, this.anchor);
    this.place(impl, this.clamp(index, this.views.length));
    return view;
  }

  insert(view: EmbeddedViewRef<unknown>, index?: number): EmbeddedViewRef<unknown> {
    const impl = asImpl(view);
    const existing = this.views.indexOf(impl);
    if (existing !== -1) return this.move(view, index ?? this.views.length - 1);
    this.place(impl, this.clamp(index, this.views.length));
    return view;
  }

  move(view: EmbeddedViewRef<unknown>, index: number): EmbeddedViewRef<unknown> {
    const impl = asImpl(view);
    const from = this.views.indexOf(impl);
    if (from === -1) return this.insert(view, index);
    this.views.splice(from, 1);
    this.place(impl, this.clamp(index, this.views.length));
    return view;
  }

  indexOf(view: EmbeddedViewRef<unknown>): number {
    return this.views.findIndex((v) => v === view);
  }

  get(index: number): EmbeddedViewRef<unknown> | null {
    return this.views[index] ?? null;
  }

  remove(index?: number): void {
    const i = this.clamp(index, this.views.length - 1);
    const [view] = this.views.splice(i, 1);
    view?.destroy();
  }

  detach(index?: number): EmbeddedViewRef<unknown> | null {
    const i = this.clamp(index, this.views.length - 1);
    const [view] = this.views.splice(i, 1);
    if (view === undefined) return null;
    detachView(view.view);
    // Detached nodes go back to a fragment, so the view can be inserted again.
    const fragment = document.createDocumentFragment();
    insertView(view.view, fragment, null);
    view.view.pending = fragment;
    return view;
  }

  clear(): void {
    for (const view of this.views.splice(0).reverse()) view.destroy();
  }
}

// ---------------------------------------------------------------------------
// Element injectors and directives
// ---------------------------------------------------------------------------

/** Options for `elementInjector()`. */
export interface ElementInjectorOptions {
  /** For `<ng-template>` anchors: the template, which also enables ViewContainerRef. */
  readonly templateRef?: TemplateRef<object>;
  /** Directive classes on the element (their providers join the injector). */
  readonly directives?: readonly Type[];
}

/**
 * Instruction: the injector of an element that hosts directives. It
 * provides ElementRef (and, on `<ng-template>`, TemplateRef and
 * ViewContainerRef) plus the directives' providers, and chains to the
 * enclosing element's or component's injector. Directive instances are
 * registered on it, so descendants can inject them.
 */
export function elementInjector(
  node: Node,
  parent: Injector,
  options: ElementInjectorOptions = {},
): Injector {
  const providers: Provider[] = [{ provide: ElementRef, useValue: new ElementRef(node) }];
  if (options.templateRef) {
    const tpl = options.templateRef;
    const owner = getActiveOwner();
    let container: ViewContainerRef | null = null;
    providers.push({ provide: TemplateRef, useValue: tpl });
    providers.push({
      provide: ViewContainerRef,
      useFactory: () => (container ??= runInOwner(owner, () => new ViewContainerRefImpl(node))),
    });
  }
  for (const type of options.directives ?? [])
    providers.push(...requireDirectiveDef(type).providers);
  const injector = new Injector(providers, parent, { kind: 'node', name: 'element' });
  const owner = getActiveOwner();
  if (owner !== null)
    addCleanup(owner, () => {
      injector.destroy();
    });
  return injector;
}

/** The container must register its cleanup on the declaring scope. */
function runInOwner<T>(owner: Owner | null, fn: () => T): T {
  return owner === null ? fn() : runWithOwner(owner, fn);
}

/** Input getters and output handlers of one directive, as passed to `directives()`. */
export interface DirectiveBindings {
  readonly inputs?: Readonly<Record<string, () => unknown>>;
  readonly outputs?: Readonly<Record<string, (value: unknown) => unknown>>;
}

/** Creates one directive with reactive inputs and output listeners. */
function createDirective<T extends object>(
  type: Type<T>,
  bindings: DirectiveBindings,
  injector: Injector,
  parentOwner: Owner | null,
): ComponentHandle<T> {
  const inputEntries = Object.entries(bindings.inputs ?? {});
  const listeners = Object.fromEntries(
    Object.entries(bindings.outputs ?? {}).map(([name, handler]) => [
      name,
      (value: unknown) => {
        batch(() => handler(value));
      },
    ]),
  );
  let handle: ComponentHandle<T> | null = null;
  effect(() => {
    const values: Record<string, unknown> = {};
    for (const [name, get] of inputEntries) values[name] = get();
    untracked(() => {
      if (handle === null) {
        handle = createDirectiveInstance(type, {
          inputs: values,
          parentOwner,
          injector,
          listeners,
        });
      } else if (inputEntries.length > 0) {
        handle.setInputs(values);
      }
    });
  });
  const created = handle as ComponentHandle<T> | null;
  if (created === null)
    throw new Error(
      'LIPI-R105: Directive creation did not complete. This is probably a bug in LIPI; please report it.',
    );
  return created;
}

/** A directive class with its bindings, as passed to {@link directives}. */
export type DirectiveEntry = readonly [Type<object>, DirectiveBindings];

/**
 * Instruction: creates the directives of one element, using the element's
 * injector (which provides the element as ElementRef). Each directive is
 * registered on that injector first, so directives on the same element can
 * inject each other regardless of their order; a cycle fails with
 * LIPI-DI002. Returns the instances in `entries` order. The directives are
 * destroyed with the active view scope. `ngAfterViewInit` runs after all of
 * them are created.
 */
export function directives(
  injector: Injector,
  entries: readonly DirectiveEntry[],
  hostComponentFollows = false,
): object[] {
  const parentOwner = getActiveOwner();
  const handles = new Map<Type<object>, ComponentHandle<object>>();
  const registered = new Set<Type<object>>();
  for (const [type, bindings] of entries) {
    if (registered.has(type)) continue;
    registered.add(type);
    injector.provideFactory(type, () => {
      // Created in the view's scope, even when first injected by a sibling.
      const handle = untracked(() =>
        runInOwner(parentOwner, () => createDirective(type, bindings, injector, parentOwner)),
      );
      handles.set(type, handle);
      return handle.instance;
    });
  }
  const instances = entries.map(([type]) => injector.get<object>(type, { self: true }));
  const created = [...registered].flatMap((type) => handles.get(type) ?? []);
  if (hostComponentFollows) pendingAfterViewInit.set(injector, created);
  else for (const handle of created) handle.afterViewInit();
  return instances;
}

/** Directives waiting for their element's component (see {@link hostComponent}). */
const pendingAfterViewInit = new WeakMap<Injector, ComponentHandle<object>[]>();

/**
 * Instruction, after the component of an element that also has directives
 * was created: makes the component injectable on the element (by its class,
 * and as HOST_COMPONENT), then runs the directives' `ngAfterViewInit`.
 */
export function hostComponent(injector: Injector, ref: ComponentRef<object>): void {
  injector.provideValue(ref.instance.constructor, ref.instance);
  injector.provideValue(HOST_COMPONENT, { instance: ref.instance, injector: ref.handle.injector });
  const pending = pendingAfterViewInit.get(injector) ?? [];
  pendingAfterViewInit.delete(injector);
  for (const handle of pending) handle.afterViewInit();
}

/** Instruction for a single directive; see {@link directives}. */
export function directive<T extends object>(
  type: Type<T>,
  bindings: DirectiveBindings,
  injector: Injector,
): T {
  return directives(injector, [[type, bindings]])[0] as T;
}

// ---------------------------------------------------------------------------
// Pipes
// ---------------------------------------------------------------------------

/**
 * Instruction: instantiates a pipe for one usage site and returns its
 * transform. Pure pipes are memoized (same arguments → cached result) and run
 * untracked; impure pipes run on every evaluation.
 */
export function pipe(type: Type, injector: Injector): (...args: unknown[]) => unknown {
  const def = requirePipeDef(type);
  const instance = untracked(() =>
    runInInjectionContext(
      injector,
      () => new (type as new () => { transform(...a: unknown[]): unknown })(),
    ),
  );
  const owner = getActiveOwner();
  const destroy = (instance as { ngOnDestroy?: () => void }).ngOnDestroy;
  if (owner !== null && typeof destroy === 'function')
    addCleanup(owner, () => {
      destroy.call(instance);
    });
  if (!def.pure) return (...args) => instance.transform(...args);
  let last: unknown[] | null = null;
  let result: unknown;
  return (...args) => {
    if (last !== null && last.length === args.length && last.every((v, i) => Object.is(v, args[i])))
      return result;
    last = args;
    result = untracked(() => instance.transform(...args));
    return result;
  };
}

// ---------------------------------------------------------------------------
// Content projection
// ---------------------------------------------------------------------------

/**
 * Instruction for `<ng-content>`: inserts the parent-provided content of
 * slot `index` before `anchor`. The content belongs to the parent and keeps
 * its state when the slot is removed and shown again.
 */
export function projectContent(anchor: Node, context: RenderContext, index: number): void {
  const view = context.projection[index] as View | null | undefined;
  if (!view) return;
  recordViewStart(view.first, anchor);
  recordProjectionSlot(context.host, index, anchor);
  insertView(view, anchorParent(anchor), anchor);
}

/** Renders projected content (in the parent's scope) for a child component. */
export function renderProjection(
  owner: Owner | null,
  slots: readonly ((() => unknown) | null)[],
  host?: Element,
): (View | null)[] {
  return slots.map((render, slot) =>
    render === null
      ? null
      : renderView(
          owner,
          render,
          'Projected content',
          host ? { kind: 'projection', host, slot } : undefined,
        ),
  );
}

export { detachView };

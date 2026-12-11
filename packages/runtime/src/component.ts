/**
 * Component mounting: creates the instance (STEP 3's createComponentInstance),
 * renders its compiled template into a host element, then runs
 * `ngAfterViewInit`. Child components inside templates use {@link component}.
 */
import {
  createComponentInstance,
  requireComponentDef,
  type ComponentDef,
  type ComponentHandle,
  type RenderContext,
} from '@lipi-js/core/internal';
import { ElementRef, type Injector, type Type } from '@lipi-js/core';
import { batch, effect, untracked } from '@lipi-js/reactivity';
import { addCleanup, getActiveOwner, type Owner } from '@lipi-js/reactivity/internal';
import { devtoolsHook } from './devtools-hook.js';
import { hasServerStyle, isServerRendering, markHost } from './hydration.js';
import { renderProjection } from './structure.js';
import { renderView } from './view.js';

/** A mounted component: its instance and host element, plus `setInput()` and `destroy()`. */
export interface ComponentRef<T> {
  readonly instance: T;
  /** The element the component rendered into. */
  readonly hostElement: Element;
  readonly handle: ComponentHandle<T>;
  readonly destroyed: boolean;
  /** Sets an input by public name. */
  setInput(name: string, value: unknown): void;
  /**
   * Destroys the component (ngOnDestroy, effects, listeners) and removes the
   * DOM it rendered. A host element created by LIPI is removed too.
   */
  destroy(): void;
}

/** Options for `createComponent()`. */
export interface CreateComponentOptions {
  /** Element to render into. Defaults to a new element named after the selector. */
  host?: Element;
  /** Initial inputs by public name. */
  inputs?: Readonly<Record<string, unknown>>;
  /** Owner scope; destroying it destroys the component. Defaults to the active owner. */
  parentOwner?: Owner | null;
  /** Parent injector (the parent component's or the application's). */
  injector?: Injector | null;
  /** Projected content views, one per `<ng-content>` slot. */
  projection?: readonly (object | null)[];
  /** Output listeners by public name, subscribed before inputs are applied. */
  listeners?: Readonly<Record<string, (value: unknown) => void>>;
  /**
   * Remove `host` when the component is destroyed even though the caller
   * passed it (for hosts the caller created, e.g. a router outlet's).
   */
  removeHost?: boolean;
}

/** Element name used when a component's selector has no element name. */
export const DEFAULT_HOST_TAG = 'lipi-component';

/** Per document: component definitions whose global styles are already injected. */
const injectedStyles = new WeakMap<Document, WeakSet<ComponentDef>>();

function styleElement(doc: Document, css: readonly string[], key: string): HTMLStyleElement {
  const style = doc.createElement('style');
  // Lets hydration see that the server already added these styles.
  style.setAttribute('data-lipi-style', key);
  style.textContent = css.join('\n');
  return style;
}

function styleKey(def: ComponentDef): string {
  return def.scopeId ?? def.name;
}

/**
 * Prepares the host for the component's styles and returns where to render:
 * - Emulated (default): CSS injected once into <head>; host gets `_lipi-h-<id>`.
 * - None: CSS injected once into <head>.
 * - ShadowDom: an open shadow root with its own <style>.
 */
function prepareHost(def: ComponentDef, host: Element): Node {
  const doc = host.ownerDocument;
  if (def.encapsulation === 'shadow-dom') {
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    if (def.compiledStyles.length > 0 && !hasServerStyle(root, styleKey(def)))
      root.appendChild(styleElement(doc, def.compiledStyles, styleKey(def)));
    return root;
  }
  if (def.encapsulation === 'emulated' && def.scopeId !== null) {
    host.setAttribute(`_lipi-h-${def.scopeId}`, '');
  }
  if (def.compiledStyles.length > 0) {
    let done = injectedStyles.get(doc);
    if (done === undefined) injectedStyles.set(doc, (done = new WeakSet()));
    if (!done.has(def)) {
      done.add(def);
      if (!hasServerStyle(doc.head, styleKey(def)))
        doc.head.appendChild(styleElement(doc, def.compiledStyles, styleKey(def)));
    }
  }
  return host;
}

/**
 * Creates a component and renders it into `options.host` (appending to its
 * existing content) or into a new element that the caller inserts.
 */
export function createComponent<T extends object>(
  type: Type<T>,
  options: CreateComponentOptions = {},
): ComponentRef<T> {
  const def = requireComponentDef(type);
  const renderFn = def.render;
  if (renderFn === null) {
    throw new Error(
      `LIPI-R102: '${def.name}' has no compiled template, so it can't be rendered. Templates are compiled at build time: check that the lipi() plugin from @lipi-js/compiler is in your Vite config and that this file is processed by it. Without the compiler, pass a render function: defineComponent(type, metadata, { render }).`,
    );
  }
  const ownsHost = options.host === undefined || options.removeHost === true;
  const host = options.host ?? document.createElement(def.hostTagName ?? DEFAULT_HOST_TAG);
  markHost(host);

  const handle = createComponentInstance(type, {
    inputs: options.inputs ?? {},
    parentOwner: options.parentOwner === undefined ? getActiveOwner() : options.parentOwner,
    injector: options.injector ?? null,
    providers: [{ provide: ElementRef, useValue: new ElementRef(host) }],
    listeners: options.listeners ?? {},
  });

  const context: RenderContext = {
    refresh: handle.refresh,
    markForCheck: () => {
      handle.markForCheck();
    },
    injector: handle.injector,
    projection: options.projection ?? [],
    host,
  };
  let rendered: Node[];
  try {
    const target = prepareHost(def, host);
    const view = renderView(
      handle.owner,
      () => renderFn(handle.instance, context),
      `The template of '${def.name}'`,
      { kind: 'host', host, root: target },
    );
    rendered = [];
    for (let node: Node | null = view.first; node !== null; node = node.nextSibling) {
      rendered.push(node);
      if (node === view.last) break;
    }
    if (view.pending !== null) target.appendChild(view.pending);
    view.pending = null;
    handle.afterViewInit();
    const devtools = devtoolsHook();
    if (devtools !== null && !isServerRendering()) {
      devtools.componentCreated({ handle: handle, host });
      addCleanup(handle.owner, () => {
        devtools.componentDestroyed(handle.instance);
      });
    }
  } catch (error) {
    handle.destroy();
    throw error;
  }

  const removeDom = (): void => {
    if (ownsHost) host.remove();
    else for (const node of rendered) node.parentNode?.removeChild(node);
  };

  return {
    instance: handle.instance,
    hostElement: host,
    handle,
    get destroyed() {
      return handle.destroyed;
    },
    setInput(name, value) {
      handle.setInput(name, value);
    },
    destroy() {
      if (handle.destroyed) return;
      try {
        handle.destroy();
      } finally {
        removeDom();
      }
    },
  };
}

/** Input getters and output handlers of a child component, as passed to `component()`. */
export interface ComponentBindings {
  /** Input bindings: public name → value getter (tracked). */
  readonly inputs?: Readonly<Record<string, () => unknown>>;
  /** Output listeners: public name → handler. */
  readonly outputs?: Readonly<Record<string, (value: unknown) => unknown>>;
}

/**
 * Template instruction for a child component on an existing host element.
 * `parentInjector` is the enclosing component's injector (compiled code
 * passes `context.injector`), so injectors follow the component tree.
 * Input getters are tracked: when they change, the inputs are updated (one
 * `ngOnChanges` call per change). The component is destroyed with the
 * active view scope.
 */
export function component<T extends object>(
  host: Element,
  type: Type<T>,
  bindings: ComponentBindings = {},
  parentInjector: Injector | null = null,
  projection: readonly ((() => unknown) | null)[] = [],
): ComponentRef<T> {
  const parentOwner = getActiveOwner();
  // Projected content is rendered once, in the parent's scope.
  const projected = renderProjection(parentOwner, projection, host);
  const inputEntries = Object.entries(bindings.inputs ?? {});
  const listeners = Object.fromEntries(
    Object.entries(bindings.outputs ?? {}).map(([name, handler]) => [
      name,
      (value: unknown) => {
        batch(() => handler(value));
      },
    ]),
  );
  let ref: ComponentRef<T> | null = null;

  effect(() => {
    const values: Record<string, unknown> = {};
    for (const [name, get] of inputEntries) values[name] = get();
    untracked(() => {
      if (ref === null) {
        ref = createComponent(type, {
          host,
          inputs: values,
          parentOwner,
          injector: parentInjector,
          projection: projected,
          listeners,
        });
      } else if (inputEntries.length > 0) {
        ref.handle.setInputs(values);
      }
    });
  });

  const created = ref as ComponentRef<T> | null;
  if (created === null)
    throw new Error(
      'LIPI-R105: Component creation did not complete. This is probably a bug in LIPI; please report it.',
    );
  return created;
}

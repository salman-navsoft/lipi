import {
  createEnvironmentInjector,
  PendingTasks,
  type Injector,
  type Provider,
  type Type,
} from '@lipi-js/core';
import { requireComponentDef } from '@lipi-js/core/internal';
import { createOwner, disposeOwner } from '@lipi-js/reactivity/internal';
import {
  CLIENT_HYDRATION,
  createComponent,
  finishHydration,
  startHydration,
  type ComponentRef,
} from '@lipi-js/runtime';

/** Options for `bootstrapApplication()`. */
export interface BootstrapOptions {
  /**
   * Element (or CSS selector) to render into. Defaults to the first element
   * matching the root component's selector.
   */
  target?: Element | string;
  /** Initial inputs of the root component. */
  inputs?: Readonly<Record<string, unknown>>;
  /** Application-wide providers (the root injector). */
  providers?: readonly Provider[];
}

/** A running application. */
export interface ApplicationRef<T> {
  readonly component: ComponentRef<T>;
  /** The application (root) injector. */
  readonly injector: Injector;
  readonly destroyed: boolean;
  /** Resolves when no navigation or HTTP request is pending. */
  whenStable(): Promise<void>;
  /** Destroys every component, effect, listener and service, and removes the rendered DOM. */
  destroy(): void;
}

function resolveTarget(type: Type, target: Element | string | undefined): Element {
  if (typeof target === 'object') return target;
  const def = requireComponentDef(type);
  const selector = target ?? def.selector;
  if (selector === null) {
    throw new Error(
      `LIPI-P001: Can't bootstrap '${def.name}': it has no selector, so pass a target element, e.g. bootstrapApplication(${def.name}, { target: '#app' }).`,
    );
  }
  const element = document.querySelector(selector);
  if (element === null) {
    throw new Error(
      `LIPI-P002: Can't bootstrap '${def.name}': no element matches '${selector}' in the document.`,
    );
  }
  return element;
}

/**
 * Starts a LIPI application in the browser: renders `type` into its target
 * element, replacing the element's existing content (such as a loading
 * message).
 *
 * ```ts
 * bootstrapApplication(AppComponent); // renders into <app-root>
 * ```
 */
export function bootstrapApplication<T extends object>(
  type: Type<T>,
  options: BootstrapOptions = {},
): ApplicationRef<T> {
  const host = resolveTarget(type, options.target);
  const injector = createEnvironmentInjector(options.providers ?? [], null, {
    isRoot: true,
    name: 'root',
  });
  const root = createOwner(null);
  // Hydration keeps the server-rendered DOM and claims it while rendering.
  const hydration = injector.get(CLIENT_HYDRATION, { optional: true });
  const hydrating = hydration !== null && startHydration(hydration, host);
  if (!hydrating) host.textContent = '';
  let ref: ComponentRef<T>;
  try {
    ref = createComponent(type, {
      host,
      parentOwner: root,
      inputs: options.inputs ?? {},
      injector,
    });
  } catch (error) {
    if (hydrating) finishHydration();
    try {
      disposeOwner(root);
    } finally {
      injector.destroy();
    }
    throw error;
  }
  const pendingTasks = injector.get(PendingTasks);
  // Unclaimed server nodes are removed once the app has settled.
  if (hydrating) void pendingTasks.whenStable().then(finishHydration);
  let destroyed = false;
  return {
    component: ref,
    injector,
    get destroyed() {
      return destroyed;
    },
    whenStable: () => pendingTasks.whenStable(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (hydrating) finishHydration();
      try {
        ref.destroy();
      } finally {
        try {
          disposeOwner(root);
        } finally {
          injector.destroy();
        }
      }
    },
  };
}

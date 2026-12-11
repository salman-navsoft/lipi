/**
 * The hook @lipi-js/devtools installs to see components come and go. Without
 * it, the runtime only checks for null.
 */
import type { ComponentHandle } from '@lipi-js/core/internal';

/** Passed to `DevtoolsHook.componentCreated`: the new component's handle and host element. */
export interface ComponentCreatedEvent {
  readonly handle: ComponentHandle<object>;
  readonly host: Element;
}

/**
 * Callbacks the runtime calls when a component is created or destroyed.
 * Installed with `setDevtoolsHook()`.
 */
export interface DevtoolsHook {
  componentCreated(event: ComponentCreatedEvent): void;
  componentDestroyed(instance: object): void;
}

let hook: DevtoolsHook | null = null;

/** Installs (or with null, removes) the devtools hook. */
export function setDevtoolsHook(value: DevtoolsHook | null): void {
  hook = value;
}

export function devtoolsHook(): DevtoolsHook | null {
  return hook;
}

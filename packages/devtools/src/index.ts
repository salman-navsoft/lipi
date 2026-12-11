/**
 * @lipi-js/devtools — inspect a running LIPI app during development.
 *
 * ```ts
 * // main.ts — before bootstrapApplication
 * if (import.meta.env.DEV) {
 *   const { enableDevtools } = await import('@lipi-js/devtools');
 *   enableDevtools(); // Ctrl+Shift+L toggles the panel; also globalThis.__LIPI_DEVTOOLS__
 * }
 * ```
 *
 * In production builds `import.meta.env.DEV` is false, so none of this code
 * is bundled.
 */
import { effect, signal, untracked, type Injector, type Signal } from '@lipi-js/core';
import { tokenName } from '@lipi-js/di';
import { setDevtoolsHook, type ComponentCreatedEvent } from '@lipi-js/runtime';
import { createPanel, type Panel } from './panel.js';
import { signalFields } from './signals.js';

export { preview } from './panel.js';
export { signalFields } from './signals.js';

/** A live component. */
export interface ComponentRecord {
  readonly id: number;
  readonly name: string;
  readonly selector: string | null;
  readonly host: Element;
  readonly instance: object;
  readonly injector: Injector;
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
}

/** What `inspect()` reports about a component. */
export interface ComponentDetails {
  readonly name: string;
  readonly selector: string | null;
  readonly host: Element;
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  /** Signal fields of the instance (inputs, models, signals, computeds) and their current values. */
  readonly signals: Readonly<Record<string, unknown>>;
  /** Tokens provided by the component's own injector. */
  readonly providers: readonly string[];
  /** The nearest component around this one, or null. */
  readonly parent: string | null;
}

/** Options for `enableDevtools()`. */
export interface DevtoolsOptions {
  /** Show the in-page panel (default true). */
  readonly panel?: boolean;
  /** Keyboard shortcut that toggles the panel. Default `Ctrl+Shift+L`. */
  readonly shortcut?: {
    readonly key: string;
    readonly ctrl?: boolean;
    readonly shift?: boolean;
    readonly alt?: boolean;
  };
}

/** The handle returned by `enableDevtools()`: the live components, inspection and the panel. */
export interface Devtools {
  /** Live components, in creation order. */
  readonly components: Signal<readonly ComponentRecord[]>;
  /** The component of an element (or instance), or null. */
  find(target: Element | object): ComponentRecord | null;
  /** The component around `record` (by DOM position), or null. */
  parentOf(record: ComponentRecord): ComponentRecord | null;
  inspect(target: Element | object): ComponentDetails | null;
  readonly isOpen: Signal<boolean>;
  open(): void;
  close(): void;
  toggle(): void;
  /** Removes the hook, the panel and the shortcut. */
  disable(): void;
}

let active: Devtools | null = null;

/** Starts collecting components (call it before bootstrapping) and adds the panel. */
export function enableDevtools(options: DevtoolsOptions = {}): Devtools {
  if (active !== null) return active;
  const components = signal<readonly ComponentRecord[]>([]);
  const byInstance = new Map<object, ComponentRecord>();
  const byHost = new Map<Element, ComponentRecord>();
  let nextId = 0;

  setDevtoolsHook({
    componentCreated({ handle, host }: ComponentCreatedEvent) {
      const def = handle.def as { name: string; selector?: string | null };
      const record: ComponentRecord = {
        id: ++nextId,
        name: def.name,
        selector: def.selector ?? null,
        host,
        instance: handle.instance,
        injector: handle.injector,
        inputNames: handle.inputNames,
        outputNames: handle.outputNames,
      };
      byInstance.set(handle.instance, record);
      byHost.set(host, record);
      components.update((list) => [...list, record]);
    },
    componentDestroyed(instance) {
      const record = byInstance.get(instance);
      if (record === undefined) return;
      byInstance.delete(instance);
      byHost.delete(record.host);
      components.update((list) => list.filter((r) => r !== record));
    },
  });

  const find = (target: Element | object): ComponentRecord | null =>
    byInstance.get(target) ?? (target instanceof Element ? (byHost.get(target) ?? null) : null);

  const parentOf = (record: ComponentRecord): ComponentRecord | null => {
    let node: Node | null = record.host.parentNode;
    while (node !== null) {
      if (node instanceof Element) {
        const found = byHost.get(node);
        if (found) return found;
      }
      node = node instanceof ShadowRoot ? node.host : node.parentNode;
    }
    return null;
  };

  const inspect = (target: Element | object): ComponentDetails | null => {
    const record = find(target);
    if (record === null) return null;
    return {
      name: record.name,
      selector: record.selector,
      host: record.host,
      inputs: record.inputNames,
      outputs: record.outputNames,
      signals: Object.fromEntries(signalFields(record.instance).map(([k, s]) => [k, untracked(s)])),
      providers: (record.injector as Injector & { debugTokens(): unknown[] })
        .debugTokens()
        .map(tokenName),
      parent: parentOf(record)?.name ?? null,
    };
  };

  const isOpen = signal(false);
  let panel: Panel | null = null;
  const showPanel = options.panel !== false && typeof document !== 'undefined';
  const panelEffect = showPanel
    ? effect(() => {
        const open = isOpen();
        untracked(() => {
          if (open) {
            panel ??= createPanel({
              components,
              parentOf,
              inspect,
              close: () => {
                isOpen.set(false);
              },
            });
            panel.show();
          } else {
            panel?.hide();
          }
        });
      })
    : null;

  const shortcut = options.shortcut ?? { key: 'l', ctrl: true, shift: true };
  const onKey = (event: KeyboardEvent): void => {
    if (
      event.key.toLowerCase() === shortcut.key.toLowerCase() &&
      event.ctrlKey === (shortcut.ctrl ?? false) &&
      event.shiftKey === (shortcut.shift ?? false) &&
      event.altKey === (shortcut.alt ?? false)
    ) {
      event.preventDefault();
      isOpen.update((v) => !v);
    }
  };
  if (showPanel) window.addEventListener('keydown', onKey);

  const devtools: Devtools = {
    components: components.asReadonly(),
    find,
    parentOf,
    inspect,
    isOpen: isOpen.asReadonly(),
    open: () => {
      isOpen.set(true);
    },
    close: () => {
      isOpen.set(false);
    },
    toggle: () => {
      isOpen.update((v) => !v);
    },
    disable: () => {
      setDevtoolsHook(null);
      panelEffect?.destroy();
      panel?.destroy();
      if (showPanel) window.removeEventListener('keydown', onKey);
      delete (globalThis as { __LIPI_DEVTOOLS__?: Devtools }).__LIPI_DEVTOOLS__;
      active = null;
    },
  };
  (globalThis as { __LIPI_DEVTOOLS__?: Devtools }).__LIPI_DEVTOOLS__ = devtools;
  active = devtools;
  return devtools;
}

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

/**
 * @lipi-js/testing — test utilities: render a component with providers, inject
 * services, wait for stability, clean up.
 *
 * ```ts
 * import { render, TestBed } from '@lipi-js/testing';
 *
 * it('counts', async () => {
 *   const fixture = render(CounterComponent, { inputs: { start: 2 } });
 *   fixture.query<HTMLButtonElement>('button')?.click();
 *   expect(fixture.text('.count')).toBe('3');
 * });
 * ```
 *
 * Bindings update synchronously through signals, so there is no
 * `detectChanges()`; `await fixture.whenStable()` waits for navigation and
 * HTTP requests.
 */
import {
  createEnvironmentInjector,
  PendingTasks,
  type Injector,
  type Provider,
  type ProviderToken,
  type Type,
} from '@lipi-js/core';
import { createOwner, disposeOwner, type Owner } from '@lipi-js/reactivity/internal';
import { MemoryHistory, provideRouter, Router, type Routes } from '@lipi-js/router';
import { createComponent, type ComponentRef } from '@lipi-js/runtime';

/** Options for `render()`. */
export interface RenderOptions {
  /** Initial inputs by public name. */
  readonly inputs?: Readonly<Record<string, unknown>>;
  /** Extra providers for this render (added to TestBed's). */
  readonly providers?: readonly Provider[];
  /** Attach the host element to `document.body` (default true). */
  readonly attach?: boolean;
}

/** A rendered component, returned by `render()`, with query and update helpers. */
export interface ComponentFixture<T> {
  readonly instance: T;
  /** The component's host element. */
  readonly element: HTMLElement;
  /** The test's root injector (TestBed's). */
  readonly injector: Injector;
  /** Sets an input by public name (bindings update immediately). */
  setInput(name: string, value: unknown): void;
  /** Resolves when no navigation or HTTP request is pending. */
  whenStable(): Promise<void>;
  /** Resolves `token` from the component's own injector (its `providers`, then up). */
  inject<V>(token: ProviderToken<V>): V;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- like querySelector<E>()
  query<E extends Element = HTMLElement>(selector: string): E | null;
  queryAll<E extends Element = HTMLElement>(selector: string): E[];
  /** Text of the element matching `selector` (or the host), whitespace collapsed. */
  text(selector?: string): string;
  destroy(): void;
}

interface TestState {
  providers: Provider[];
  overrides: Provider[];
  injector: Injector | null;
  owner: Owner | null;
  fixtures: ComponentRef<object>[];
}

const state: TestState = {
  providers: [],
  overrides: [],
  injector: null,
  owner: null,
  fixtures: [],
};

function rootInjector(): Injector {
  return (state.injector ??= createEnvironmentInjector(
    [...state.providers, ...state.overrides],
    null,
    { isRoot: true, name: 'test root' },
  ));
}

function assertNotStarted(what: string): void {
  if (state.injector !== null) {
    throw new Error(
      `LIPI-T001: TestBed.${what}() must be called before the first render() or inject() of a test.`,
    );
  }
}

/** The test's shared environment: one root injector per test (reset by `cleanup`). */
export const TestBed = {
  /** Adds root providers for this test (before the first render/inject). */
  configure(options: { readonly providers?: readonly Provider[] }): void {
    assertNotStarted('configure');
    state.providers.push(...(options.providers ?? []));
  },
  /** Replaces what `token` resolves to (before the first render/inject). */
  overrideProvider<V>(
    token: ProviderToken<V>,
    provider: { useValue: V } | { useFactory: () => V } | { useClass: Type<V> },
  ): void {
    assertNotStarted('overrideProvider');
    state.overrides.push({ provide: token, ...provider });
  },
  /** Resolves `token` from the test's root injector. */
  inject<V>(token: ProviderToken<V>): V {
    return rootInjector().get(token);
  },
  /** The root injector. */
  get injector(): Injector {
    return rootInjector();
  },
};

/** Renders `type` with TestBed's injector; destroyed by `cleanup()`. */
export function render<T extends object>(
  type: Type<T>,
  options: RenderOptions = {},
): ComponentFixture<T> {
  if ((options.providers ?? []).length > 0) {
    assertNotStarted('render with providers');
    state.providers.push(...(options.providers ?? []));
  }
  const injector = rootInjector();
  const owner = (state.owner ??= createOwner(null));
  const ref = createComponent(type, { injector, parentOwner: owner, inputs: options.inputs ?? {} });
  state.fixtures.push(ref);
  const element = ref.hostElement as HTMLElement;
  if (options.attach !== false) document.body.appendChild(element);
  return {
    instance: ref.instance,
    element,
    injector,
    setInput: (name, value) => {
      ref.setInput(name, value);
    },
    whenStable: () => injector.get(PendingTasks).whenStable(),
    inject: (token) => ref.handle.injector.get(token),
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- like querySelector<E>()
    query: <E extends Element>(selector: string) => element.querySelector<E>(selector),
    queryAll: <E extends Element>(selector: string) => [...element.querySelectorAll<E>(selector)],
    text: (selector?: string) => {
      const target = selector === undefined ? element : element.querySelector(selector);
      return (target?.textContent ?? '').replace(/\s+/g, ' ').trim();
    },
    destroy: () => {
      ref.destroy();
    },
  };
}

/** Router for tests: in-memory history starting at `url`. */
export function provideRouterTesting(routes: Routes, url = '/'): Provider[] {
  return [provideRouter(routes, { history: new MemoryHistory(url) })];
}

/** Navigates the test's router and waits until the app is stable. */
export async function navigate(url: string): Promise<boolean> {
  const ok = await TestBed.inject(Router).navigateByUrl(url);
  await TestBed.inject(PendingTasks).whenStable();
  return ok;
}

/** Destroys fixtures and the test injector; resets TestBed. Runs after each test automatically when `afterEach` is a global. */
export function cleanup(): void {
  const fixtures = state.fixtures.splice(0);
  const owner = state.owner;
  const injector = state.injector;
  state.owner = null;
  state.injector = null;
  state.providers = [];
  state.overrides = [];
  try {
    for (const f of fixtures.reverse()) f.destroy();
    if (owner !== null) disposeOwner(owner);
  } finally {
    injector?.destroy();
  }
}

const globalAfterEach = (globalThis as { afterEach?: (fn: () => void) => void }).afterEach;
if (typeof globalAfterEach === 'function') globalAfterEach(cleanup);

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

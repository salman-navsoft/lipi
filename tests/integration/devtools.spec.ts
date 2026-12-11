// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { enableDevtools, preview, type Devtools } from '@lipi-js/devtools';
import { cleanup, provideRouterTesting, render, TestBed } from '@lipi-js/testing';
import { CartComponent, ItemComponent, RoutedShellComponent } from './fixtures/devtools.js';

let devtools: Devtools;
beforeEach(() => {
  devtools = enableDevtools();
});
afterEach(() => {
  cleanup();
  devtools.disable();
});

const panelRoot = (): ShadowRoot => {
  const host = document.querySelector('[data-lipi-devtools]');
  if (host?.shadowRoot == null) throw new Error('no panel');
  return host.shadowRoot;
};
const press = (key: string, init: KeyboardEventInit = {}) =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key, ...init }));

describe('devtools registry', () => {
  it('tracks components, their nesting and their removal', () => {
    const fixture = render(CartComponent);
    const names = () => devtools.components().map((c) => c.name);
    expect(names().sort()).toEqual([
      'CartComponent',
      'ItemComponent',
      'ItemComponent',
      'ItemComponent',
    ]);
    const cart = devtools.find(fixture.instance);
    const note = devtools.find(fixture.query('#note') as Element);
    expect(note?.name).toBe('ItemComponent');
    expect(note && devtools.parentOf(note)).toBe(cart);
    expect(cart && devtools.parentOf(cart)).toBeNull();
    fixture.instance.showNote.set(false);
    expect(names()).toHaveLength(3);
    expect(globalThis.__LIPI_DEVTOOLS__).toBe(devtools);
  });

  it('inspects signals, inputs, outputs and providers', () => {
    const fixture = render(CartComponent);
    const details = devtools.inspect(fixture.instance);
    expect(details).toMatchObject({
      name: 'CartComponent',
      selector: 'x-cart',
      parent: null,
      providers: ['CartStore'],
    });
    expect(details?.signals).toMatchObject({ items: ['tea', 'milk'], showNote: true, count: 2 });
    const item = devtools.inspect(fixture.query('x-item') as Element);
    expect(item?.inputs).toEqual(['label']);
    expect(item?.signals).toEqual({ label: 'tea' });
    expect(item?.parent).toBe('CartComponent');
    expect(devtools.inspect({})).toBeNull();
  });

  it('stops tracking when disabled', () => {
    devtools.disable();
    render(ItemComponent);
    expect(devtools.components()).toEqual([]);
    expect(globalThis.__LIPI_DEVTOOLS__).toBeUndefined();
    devtools = enableDevtools();
  });
});

describe('devtools panel', () => {
  it('opens with Ctrl+Shift+L and shows a live tree and details as text', () => {
    const fixture = render(CartComponent);
    press('L', { ctrlKey: true, shiftKey: true });
    expect(devtools.isOpen()).toBe(true);
    const root = panelRoot();
    const items = [...root.querySelectorAll('[role="treeitem"]')].map((li) => li.textContent);
    expect(items[0]).toBe('<x-cart> CartComponent');
    expect(items).toHaveLength(4);
    (root.querySelector('[role="treeitem"]') as HTMLElement).click();
    const details = () => root.querySelector('[aria-label="Component details"]')?.textContent ?? '';
    expect(details()).toContain('CartComponent');
    expect(details()).toContain('["tea", "milk"]');
    fixture.instance.items.set(['tea']);
    expect(details()).toContain('["tea"]');
    // Inspected values are text, never markup.
    expect(details()).toContain('"<img src=x onerror=\\"alert(1)\\">"');
    expect(root.querySelector('img')).toBeNull();
    press('l', { ctrlKey: true, shiftKey: true });
    expect(devtools.isOpen()).toBe(false);
    expect((document.querySelector('[data-lipi-devtools]') as HTMLElement).hidden).toBe(true);
  });

  it('shows the current route', async () => {
    TestBed.configure({
      providers: [provideRouterTesting([{ path: 'x', component: ItemComponent }], '/x')],
    });
    const fixture = render(RoutedShellComponent);
    await fixture.whenStable();
    devtools.open();
    expect(panelRoot().querySelector('header')?.textContent).toContain('Route: /x');
  });
});

describe('preview', () => {
  it('summarizes values safely and briefly', () => {
    expect(preview('a'.repeat(100))).toBe(`"${'a'.repeat(80)}…"`);
    expect(preview([1, 2, 3, 4, 5, 6, 7])).toBe('[1, 2, 3, 4, 5, …2 more]');
    expect(preview({ a: 1, b: [1, 2], c: { d: 1 } })).toBe('{a: 1, b: Array(2), c: {…}}');
    expect(preview(new (class User {})())).toBe('User {}');
    expect(preview(function named() {})).toBe('ƒ named()');
    expect(preview(null)).toBe('null');
  });
});

declare global {
  var __LIPI_DEVTOOLS__: Devtools | undefined;
}

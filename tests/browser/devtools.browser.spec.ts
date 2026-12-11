/** The devtools panel in Chrome: real keyboard shortcut, visible panel, live details. */
import { afterEach, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { Component, signal } from '@lipi-js/core';
import { enableDevtools } from '@lipi-js/devtools';
import { createComponent, type ComponentRef } from '@lipi-js/runtime';

@Component({
  selector: 'x-dev-counter',
  template: `<button (click)="n.set(n() + 1)">{{ n() }}</button>`,
})
class DevCounter {
  readonly n = signal(0);
}

const devtools = enableDevtools();
let ref: ComponentRef<DevCounter> | null = null;
afterEach(() => {
  ref?.destroy();
  devtools.disable();
});

it('opens with Ctrl+Shift+L and follows signal changes', async () => {
  ref = createComponent(DevCounter);
  document.body.appendChild(ref.hostElement);
  await userEvent.keyboard('{Control>}{Shift>}L{/Shift}{/Control}');
  const host = document.querySelector('[data-lipi-devtools]') as HTMLElement;
  const root = host.shadowRoot as ShadowRoot;
  const panel = root.querySelector('[role="dialog"]') as HTMLElement;
  expect(panel.getBoundingClientRect().height).toBeGreaterThan(100);
  (root.querySelector('[role="treeitem"]') as HTMLElement).click();
  const details = () => root.querySelector('[aria-label="Component details"]')?.textContent ?? '';
  expect(details()).toContain('n0');
  await userEvent.click(ref.hostElement.querySelector('button') as HTMLButtonElement);
  expect(details()).toContain('n1');
});

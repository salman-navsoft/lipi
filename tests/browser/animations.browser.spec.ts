/** CSS-class enter/leave animations with real @keyframes, in Chrome. */
import { afterEach, beforeAll, expect, it } from 'vitest';
import { Component, signal } from '@lipi-js/core';
import { ANIMATIONS } from '@lipi-js/animations';
import { createComponent, type ComponentRef } from '@lipi-js/runtime';

@Component({
  selector: 'x-css-animated',
  imports: [ANIMATIONS],
  template: `
    @if (open()) {
      <div id="box" animateEnter="grow" animateLeave="shrink">box</div>
    }
  `,
})
class CssAnimated {
  readonly open = signal(true);
}

let ref: ComponentRef<CssAnimated> | null = null;

beforeAll(() => {
  const style = document.createElement('style');
  style.textContent = `
    @keyframes grow { from { transform: scale(0.5); } to { transform: scale(1); } }
    @keyframes shrink { from { opacity: 1; } to { opacity: 0; } }
    .grow { animation: grow 150ms linear; }
    .shrink { animation: shrink 150ms linear; }
  `;
  document.head.appendChild(style);
});

afterEach(() => {
  ref?.destroy();
  ref = null;
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

it('adds the enter class while the animation runs, then removes it', async () => {
  ref = createComponent(CssAnimated);
  document.body.appendChild(ref.hostElement);
  await sleep(20);
  const box = document.getElementById('box');
  expect(box?.classList.contains('grow')).toBe(true);
  await expect.poll(() => box?.classList.contains('grow'), { timeout: 1000 }).toBe(false);
});

it('keeps a leaving element until its animation ends', async () => {
  ref = createComponent(CssAnimated);
  document.body.appendChild(ref.hostElement);
  await sleep(250);
  const box = document.getElementById('box');
  const started = performance.now();
  ref.instance.open.set(false);
  expect(box?.classList.contains('shrink')).toBe(true);
  expect(box?.isConnected).toBe(true);
  await sleep(60);
  expect(box?.isConnected).toBe(true); // mid-animation
  await expect.poll(() => box?.isConnected, { timeout: 1000 }).toBe(false);
  expect(performance.now() - started).toBeGreaterThanOrEqual(140);
});

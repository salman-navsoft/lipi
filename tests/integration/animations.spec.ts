// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEnvironmentInjector, PLATFORM } from '@lipi-js/core';
import { cssDuration, playAnimation, provideNoopAnimations } from '@lipi-js/animations';
import { createComponent, type ComponentRef } from '@lipi-js/runtime';
import { AnimatedComponent, calls, finishLeave } from './fixtures/animations.js';

const refs: ComponentRef<object>[] = [];
function mount(
  providers: Parameters<typeof createEnvironmentInjector>[0] = [],
): ComponentRef<AnimatedComponent> {
  const injector = createEnvironmentInjector(providers, null, { isRoot: true });
  const ref = createComponent(AnimatedComponent, { injector });
  document.body.appendChild(ref.hostElement);
  refs.push(ref);
  return ref;
}
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  calls.length = 0;
});
afterEach(() => {
  for (const r of refs.splice(0)) r.destroy();
  vi.unstubAllGlobals();
});

describe('animateEnter / animateLeave', () => {
  it('runs enter after insertion, and removes a leaving element only when its animation settles', async () => {
    const ref = mount();
    await flush();
    expect(calls).toEqual(['enter panel connected=true']);
    const panel = document.getElementById('panel');
    ref.instance.open.set(false);
    expect(calls).toContain('leave panel');
    // Still in the document (with the new branch after it) until the animation ends.
    expect(panel?.isConnected).toBe(true);
    expect(document.getElementById('closed')).not.toBeNull();
    finishLeave();
    await flush();
    expect(panel?.isConnected).toBe(false);
  });

  it('animates rows leaving an @for (the bulk-clear fast path is skipped)', async () => {
    const ref = mount();
    const a = document.getElementById('item-a');
    const b = document.getElementById('item-b');
    ref.instance.items.set([]);
    expect(calls.filter((c) => c.startsWith('leave item'))).toEqual([
      'leave item-a',
      'leave item-b',
    ]);
    expect([a?.isConnected, b?.isConnected]).toEqual([true, true]);
    ref.instance.items.set(['c']); // new rows render while the old ones leave
    expect(document.getElementById('item-c')).not.toBeNull();
    finishLeave();
    await flush();
    expect([a?.isConnected, b?.isConnected]).toEqual([false, false]);
    expect([...document.querySelectorAll('li')].map((li) => li.id)).toEqual(['item-c']);
  });

  it('is off with provideNoopAnimations(), on the server platform, and with reduced motion', async () => {
    const off = mount(provideNoopAnimations());
    await flush();
    off.instance.open.set(false);
    expect(document.getElementById('panel')).toBeNull();
    expect(calls).toEqual([]);

    const server = mount([{ provide: PLATFORM, useValue: 'server' }]);
    await flush();
    server.instance.open.set(false);
    expect(calls).toEqual([]);

    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }));
    const reduced = mount();
    await flush();
    reduced.instance.open.set(false);
    await flush();
    expect(calls).toEqual([]);
  });
});

describe('playAnimation', () => {
  it('adds classes, waits for the CSS duration, then removes them (enter) or keeps them (leave)', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    await playAnimation(el, 'a b', false);
    expect(el.className).toBe(''); // jsdom: no CSS durations, so it ends at once
    await playAnimation(el, ['c'], true);
    expect(el.className).toBe('c');
    await playAnimation(el, null, false);
    expect(cssDuration(el)).toBe(0);
    el.remove();
  });
});

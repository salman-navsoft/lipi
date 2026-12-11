// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal, type ComponentMetadata } from '@lipi-js/core';
import { defineComponent, setComponentDef, type ComponentRenderFn } from '@lipi-js/core/internal';
import { effect } from '@lipi-js/reactivity';
import { bindText, template } from '@lipi-js/runtime';
import { bootstrapApplication } from './index.js';

function define<T extends object>(
  type: new () => T,
  meta: ComponentMetadata,
  render: ComponentRenderFn<T>,
): void {
  setComponentDef(defineComponent(type, meta, { render }));
}

afterEach(() => {
  document.body.innerHTML = '';
});

class App {
  title = signal('Welcome to LIPI');
}
const tpl = template('<h1> </h1>');
define(App, { selector: 'app-root', template: '' }, (ctx) => {
  const h1 = tpl() as HTMLElement;
  bindText(h1.firstChild as Text, () => ctx.title());
  return h1;
});

describe('bootstrapApplication', () => {
  it("renders into the element matching the component's selector, replacing its content", () => {
    document.body.innerHTML = '<app-root>Loading…</app-root>';
    const app = bootstrapApplication(App);
    expect(document.body.innerHTML).toBe('<app-root><h1>Welcome to LIPI</h1></app-root>');
    app.component.instance.title.set('Hi');
    expect(document.querySelector('h1')?.textContent).toBe('Hi');
  });

  it('accepts a target element or selector', () => {
    document.body.innerHTML = '<main id="a"></main><main id="b"></main>';
    bootstrapApplication(App, { target: '#b' });
    expect(document.querySelector('#b')?.innerHTML).toBe('<h1>Welcome to LIPI</h1>');
    const el = document.querySelector('#a') as Element;
    bootstrapApplication(App, { target: el });
    expect(el.innerHTML).toBe('<h1>Welcome to LIPI</h1>');
  });

  it('destroys everything on destroy()', () => {
    const cleanup = vi.fn();
    class WithEffect {
      e = effect((onCleanup) => {
        onCleanup(cleanup);
      });
    }
    define(WithEffect, { selector: 'x-app', template: '' }, () => document.createTextNode('app'));
    document.body.innerHTML = '<x-app></x-app>';
    const app = bootstrapApplication(WithEffect);
    app.destroy();
    app.destroy();
    expect(app.destroyed).toBe(true);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(document.querySelector('x-app')?.innerHTML).toBe('');
  });

  it('reports a missing target element', () => {
    expect(() => bootstrapApplication(App)).toThrow(
      "LIPI-P002: Can't bootstrap 'App': no element matches 'app-root' in the document.",
    );
  });

  it('requires a target for components without a selector', () => {
    class NoSelector {}
    define(NoSelector, { template: '' }, () => document.createTextNode(''));
    expect(() => bootstrapApplication(NoSelector)).toThrow(/LIPI-P001/);
  });
});

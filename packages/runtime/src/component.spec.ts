// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  Component,
  input,
  output,
  signal,
  type ComponentMetadata,
  type SimpleChanges,
} from '@lipi-js/core';
import { defineComponent, setComponentDef, type ComponentRenderFn } from '@lipi-js/core/internal';
import { effect } from '@lipi-js/reactivity';
import { createOwner, disposeOwner, runWithOwner } from '@lipi-js/reactivity/internal';
import {
  bindText,
  component,
  createComponent,
  DEFAULT_HOST_TAG,
  listen,
  template,
} from './index.js';

/** Defines a component the way compiled code will (STEP 6). */
function define<T extends object>(
  type: new () => T,
  meta: ComponentMetadata,
  render: ComponentRenderFn<T>,
): void {
  setComponentDef(defineComponent(type, meta, { render }));
}

describe('createComponent', () => {
  it('renders the compiled template into a new host element named after the selector', () => {
    class Hello {
      name = signal('LIPI');
    }
    const tpl = template('<h1> </h1>');
    define(Hello, { selector: 'app-hello', template: '' }, (ctx) => {
      const h1 = tpl() as HTMLElement;
      bindText(h1.firstChild as Text, () => `Hello ${ctx.name()}`);
      return h1;
    });
    const ref = createComponent(Hello);
    expect(ref.hostElement.tagName).toBe('APP-HELLO');
    expect(ref.hostElement.innerHTML).toBe('<h1>Hello LIPI</h1>');
    ref.instance.name.set('world');
    expect(ref.hostElement.textContent).toBe('Hello world');
  });

  it('uses a default host tag for selectors without an element name', () => {
    class Attr {}
    define(Attr, { selector: '[attr-comp]', template: '' }, () => document.createTextNode('x'));
    expect(createComponent(Attr).hostElement.tagName.toLowerCase()).toBe(DEFAULT_HOST_TAG);
  });

  it('renders into a provided host, keeping its other content on destroy', () => {
    class Inside {}
    define(Inside, { template: '' }, () => template('<b>a</b><i>b</i>')());
    const host = document.createElement('section');
    host.innerHTML = '<span>keep</span>';
    const ref = createComponent(Inside, { host });
    expect(host.innerHTML).toBe('<span>keep</span><b>a</b><i>b</i>');
    ref.destroy();
    expect(host.innerHTML).toBe('<span>keep</span>');
  });

  it('runs lifecycle hooks in order, with afterViewInit after the DOM is in the host', () => {
    const log: string[] = [];
    let rendered: Node | undefined;
    class Life {
      title = input('');
      ngOnInit() {
        log.push(`init ${this.title()}`);
      }
      ngAfterViewInit() {
        log.push(`afterViewInit (in host: ${rendered?.parentNode?.nodeName ?? 'none'})`);
      }
      ngOnDestroy() {
        log.push('destroy');
      }
    }
    define(Life, { selector: 'x-life', template: '' }, (ctx) => {
      log.push('render');
      const t = document.createTextNode('');
      bindText(t, () => ctx.title());
      rendered = t;
      return t;
    });
    const ref = createComponent(Life, { inputs: { title: 'T' } });
    ref.destroy();
    expect(log).toEqual(['init T', 'render', 'afterViewInit (in host: X-LIFE)', 'destroy']);
  });

  it('destroys effects and listeners created by the template and removes an owned host', () => {
    const s = signal(0);
    const runs = vi.fn();
    const clicks = vi.fn();
    class Effects {}
    define(Effects, { selector: 'x-effects', template: '' }, () => {
      const button = template('<button>b</button>')() as HTMLButtonElement;
      effect(() => {
        runs(s());
      });
      listen(button, 'click', clicks);
      return button;
    });
    const ref = createComponent(Effects);
    document.body.appendChild(ref.hostElement);
    const button = ref.hostElement.querySelector('button') as HTMLButtonElement;
    ref.destroy();
    expect(ref.destroyed).toBe(true);
    expect(ref.hostElement.isConnected).toBe(false);
    s.set(1);
    button.click();
    expect(runs).toHaveBeenCalledTimes(1);
    expect(clicks).not.toHaveBeenCalled();
    ref.destroy(); // idempotent
  });

  it('rejects components without a compiled template', () => {
    @Component({ selector: 'not-compiled', template: '<p></p>' })
    class NotCompiled {}
    expect(() => createComponent(NotCompiled)).toThrow(
      /LIPI-R102: 'NotCompiled' has no compiled template/,
    );
  });

  it('cleans up when the render function throws', () => {
    const destroy = vi.fn();
    const runs = vi.fn();
    const s = signal(0);
    class Broken {
      e = effect(() => {
        runs(s());
      });
      ngOnDestroy = destroy;
    }
    define(Broken, { template: '' }, () => {
      throw new Error('render failed');
    });
    expect(() => createComponent(Broken)).toThrow('render failed');
    s.set(1);
    expect(runs).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledTimes(1); // ngOnInit had completed, so ngOnDestroy runs
  });

  it('rejects render functions that do not return a node', () => {
    class Bad {}
    define(Bad, { template: '' }, () => 'not a node');
    expect(() => createComponent(Bad)).toThrow(
      /LIPI-R103: The template of 'Bad' must return a DOM Node/,
    );
  });
});

describe('component() instruction', () => {
  class Child {
    label = input.required<string>();
    picked = output<string>();
    changes: SimpleChanges[] = [];
    log: string[] = [];
    ngOnChanges(c: SimpleChanges) {
      this.changes.push(c);
    }
    ngAfterViewInit() {
      this.log.push('child afterViewInit');
    }
    ngOnDestroy() {
      this.log.push('child destroy');
    }
  }
  define(Child, { selector: 'app-child', template: '' }, (ctx) => {
    const b = template('<b> </b>')() as HTMLElement;
    bindText(b.firstChild as Text, () => ctx.label());
    listen(b, 'click', () => {
      ctx.picked.emit(ctx.label());
    });
    return b;
  });

  it('creates the child on its host with bound inputs and outputs', () => {
    const label = signal('one');
    const picked = vi.fn();
    let child: Child | undefined;
    const owner = createOwner(null);
    const root = runWithOwner(owner, () => {
      const div = template('<div><app-child></app-child></div>')() as HTMLElement;
      child = component(div.firstChild as Element, Child, {
        inputs: { label: () => label() },
        outputs: { picked },
      }).instance;
      return div;
    });
    expect(root.innerHTML).toBe('<app-child><b>one</b></app-child>');
    label.set('two');
    expect(root.textContent).toBe('two');
    expect(child?.changes.map((c) => c['label']?.currentValue)).toEqual(['one', 'two']);
    (root.querySelector('b') as HTMLElement).click();
    expect(picked).toHaveBeenCalledWith('two');

    disposeOwner(owner);
    expect(child?.log).toEqual(['child afterViewInit', 'child destroy']);
    label.set('three');
    expect(child?.changes).toHaveLength(2);
  });

  it('calls child ngAfterViewInit before the parent', () => {
    const log: string[] = [];
    class Parent {
      ngAfterViewInit() {
        log.push('parent');
      }
    }
    class Leaf {
      ngAfterViewInit() {
        log.push('leaf');
      }
    }
    define(Leaf, { selector: 'x-leaf', template: '' }, () => document.createTextNode('leaf'));
    define(Parent, { selector: 'x-parent', template: '' }, () => {
      const el = template('<x-leaf></x-leaf>')() as Element;
      component(el, Leaf);
      return el;
    });
    createComponent(Parent);
    expect(log).toEqual(['leaf', 'parent']);
  });

  it('reports missing required inputs at creation', () => {
    const owner = createOwner(null);
    expect(() =>
      runWithOwner(owner, () => component(document.createElement('app-child'), Child)),
    ).toThrow(/LIPI-C014/);
  });
});

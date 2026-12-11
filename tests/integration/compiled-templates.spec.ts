// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { markForCheck } from '@lipi-js/core';
import { createComponent, type ComponentRef } from '@lipi-js/runtime';
import {
  BindingsComponent,
  BlocksComponent,
  EmulatedComponent,
  GlobalStylesComponent,
  ParentComponent,
  PlainFieldsComponent,
  ShadowComponent,
  SvgBlocksComponent,
  WhitespaceComponent,
} from './fixtures/bindings.js';

const refs: ComponentRef<object>[] = [];
function mount<T extends object>(type: new () => T): ComponentRef<T> {
  const ref = createComponent(type);
  document.body.appendChild(ref.hostElement);
  refs.push(ref);
  return ref;
}
const $ = (host: Element | ShadowRoot, sel: string): HTMLElement => {
  const el = host.querySelector<HTMLElement>(sel);
  if (el === null) throw new Error(`no ${sel}`);
  return el;
};

afterEach(() => {
  for (const r of refs.splice(0)) r.destroy();
  document.body.innerHTML = '';
});

describe('compiled bindings', () => {
  it('interpolates text, mixing signals and plain fields; null renders empty', () => {
    const ref = mount(BindingsComponent);
    const p = $(ref.hostElement, '#text');
    expect(p.textContent).toBe('Hello Ada, you are 36 ()');
    ref.instance.name.set('Grace');
    expect(p.textContent).toBe('Hello Grace, you are 36 ()');
  });

  it('binds properties, attributes, classes and styles', () => {
    const ref = mount(BindingsComponent);
    const h = ref.hostElement;
    const input = ($ as (h: Element, s: string) => HTMLInputElement)(h, '#prop');
    expect(input.value).toBe('Ada');
    ref.instance.locked.set(true);
    expect(input.disabled).toBe(true);

    const attr = $(h, '#attr');
    expect(attr.getAttribute('aria-label')).toBe('Label');
    expect(attr.hasAttribute('data-x')).toBe(false); // constant null attribute folded away
    ref.instance.label.set(null);
    expect(attr.hasAttribute('aria-label')).toBe(false);

    const cls = $(h, '#cls');
    expect([...cls.classList].sort()).toEqual(['a', 'b', 'static']);
    ref.instance.on.set(true);
    ref.instance.classes.set({ c: true });
    expect([...cls.classList].sort()).toEqual(['c', 'on', 'static']);

    const sty = $(h, '#sty');
    expect(sty.style.width).toBe('10px');
    expect(sty.style.color).toBe('red');
    expect(sty.style.marginTop).toBe('1px');
    ref.instance.width.set(20);
    expect(sty.style.width).toBe('20px');
  });

  it('neutralizes javascript: URLs in URL bindings', () => {
    const ref = mount(BindingsComponent);
    const a = ($ as (h: Element, s: string) => HTMLAnchorElement)(ref.hostElement, '#link');
    expect(a.getAttribute('href')).toBe('https://example.com/');
    ref.instance.url.set(' javascript:alert(1)');
    expect(a.getAttribute('href')).toBe('unsafe: javascript:alert(1)');
  });

  it('handles events with $event and key modifiers', () => {
    const ref = mount(BindingsComponent);
    $(ref.hostElement, '#btn').click();
    const key = $(ref.hostElement, '#key');
    key.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    key.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
    key.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    key.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }));
    expect(ref.instance.events).toEqual(['click:click', 'enter', 'ctrl+k']);
  });
});

describe('compiled blocks', () => {
  it('@if / @else if / @else with an alias', () => {
    const ref = mount(BlocksComponent);
    const h = ref.hostElement;
    expect(h.textContent).toContain('nobody');
    ref.instance.loading.set(true);
    expect(h.textContent).toContain('loading');
    ref.instance.user.set({ name: 'Ada' });
    expect($(h, '#user').textContent).toBe('Ada');
    ref.instance.user.set({ name: 'Grace' });
    expect($(h, '#user').textContent).toBe('Grace');
  });

  it('@for with every context variable and @empty', () => {
    const ref = mount(BlocksComponent);
    const rows = () => [...ref.hostElement.querySelectorAll('li')].map((li) => li.textContent);
    expect(rows()).toEqual([
      '0:x:true:false:true:false:3:0',
      '1:y:false:false:false:true:3:1',
      '2:z:false:true:true:false:3:2',
    ]);
    ref.instance.items.set(['z', 'x']);
    expect(rows()).toEqual(['0:z:true:false:true:false:2:0', '1:x:false:true:false:true:2:1']);
    ref.instance.items.set([]);
    expect(rows()).toEqual(['empty']);
  });

  it('@switch and @let', () => {
    const ref = mount(BlocksComponent);
    const h = ref.hostElement;
    expect($(h, '#mode').textContent).toBe('A');
    ref.instance.mode.set('b');
    expect($(h, '#mode').textContent).toBe('B');
    ref.instance.mode.set('zzz');
    expect($(h, '#mode').textContent).toBe('other');
    expect($(h, '#total').textContent).toBe('6');
    ref.instance.items.set(['a']);
    expect($(h, '#total').textContent).toBe('2');
    // @let between text and interpolations on one line (no node of its own).
    expect($(h, '#inline-let').textContent).toBe('Hello  zzz');
    expect($(h, '#lets').textContent).toBe('  2');
    ref.instance.mode.set('a');
    expect($(h, '#inline-let').textContent).toBe('Hello  a');
  });
});

describe('SVG', () => {
  it('creates elements of blocks inside <svg> as SVG elements (HTML again in foreignObject)', () => {
    const ref = mount(SvgBlocksComponent);
    const h = ref.hostElement;
    const SVG = 'http://www.w3.org/2000/svg';
    expect($(h, 'circle').namespaceURI).toBe(SVG);
    const rects = [...h.querySelectorAll('rect')];
    expect(rects.map((r) => [r.namespaceURI, r.getAttribute('x')])).toEqual([
      [SVG, '1'],
      [SVG, '2'],
    ]);
    expect($(h, '#html-in-svg').namespaceURI).toBe('http://www.w3.org/1999/xhtml');
    ref.instance.bars.set([1, 2, 3]);
    expect(h.querySelectorAll('rect')[2]?.namespaceURI).toBe(SVG);
  });
});

describe('plain fields (ADR-006)', () => {
  it('re-renders plain fields after template event handlers', () => {
    const ref = mount(PlainFieldsComponent);
    const h = ref.hostElement;
    $(h, '#inc').click();
    $(h, '#inc').click();
    expect($(h, '#count').textContent).toBe('2');
  });

  it('needs markForCheck() for changes made outside template events', () => {
    const ref = mount(PlainFieldsComponent);
    ref.instance.later = 'after';
    expect($(ref.hostElement, '#later').textContent).toBe('before');
    markForCheck(ref.instance);
    expect($(ref.hostElement, '#later').textContent).toBe('after');
  });

  it('supports element references in handlers', () => {
    const ref = mount(PlainFieldsComponent);
    $(ref.hostElement, '#copy').click();
    expect($(ref.hostElement, '#copied').textContent).toBe('typed');
  });

  it('rejects markForCheck on non-components', () => {
    expect(() => {
      markForCheck({});
    }).toThrow(/LIPI-C021/);
  });
});

describe('child components', () => {
  it('passes static and bound inputs, two-way values, outputs and host bindings', () => {
    const ref = mount(ParentComponent);
    const h = ref.hostElement;
    const children = h.querySelectorAll('x-child');
    expect(children[0]?.textContent).toContain('static|0');
    expect(children[1]?.textContent).toContain('dyn|5');
    expect(children[1]?.classList.contains('host-class')).toBe(true);
    expect($(h, '#ref').textContent).toBe('dyn');

    ref.instance.dynamic.set('changed');
    expect(children[1]?.textContent).toContain('changed|5');
    expect($(h, '#ref').textContent).toBe('changed');

    (children[1]?.querySelector('.child-btn') as HTMLElement).click();
    expect(ref.instance.shared()).toBe(6); // [(value)] wrote back into the signal
    expect($(h, '#shared').textContent).toBe('6');
    expect(ref.instance.log).toEqual(['changed']);

    ref.instance.shared.set(10);
    expect(children[1]?.textContent).toContain('changed|10');
  });
});

describe('whitespace', () => {
  it('collapses whitespace but keeps <pre> as written', () => {
    const ref = mount(WhitespaceComponent);
    expect($(ref.hostElement, '#ws').innerHTML.replace(/ _lipi-c-\w+=""/g, '')).toBe(
      '<b>a</b> <i>b</i> text with spaces ',
    );
    expect($(ref.hostElement, '#pre').textContent).toBe('  keep\n   this  ');
  });
});

describe('style encapsulation', () => {
  it('emulated: scoped CSS injected once, host and content attributes set', () => {
    const a = mount(EmulatedComponent);
    mount(EmulatedComponent);
    const host = a.hostElement;
    const hostAttr = [...host.attributes].find((x) => x.name.startsWith('_lipi-h-'))?.name;
    const contentAttr = [...$(host, 'p').attributes].find((x) =>
      x.name.startsWith('_lipi-c-'),
    )?.name;
    expect(hostAttr).toBeDefined();
    expect(contentAttr).toBeDefined();
    const styles = [...document.head.querySelectorAll('style')].filter((s) =>
      s.textContent.includes('rgb(1, 2, 3)'),
    );
    expect(styles).toHaveLength(1);
    expect(styles[0]?.textContent).toContain(`.styled[${contentAttr as string}]`);
    expect(styles[0]?.textContent).toContain(`[${hostAttr as string}]{`);
  });

  it('none: CSS injected unscoped, no scope attributes', () => {
    const ref = mount(GlobalStylesComponent);
    expect([...$(ref.hostElement, 'p').attributes].some((x) => x.name.startsWith('_lipi-'))).toBe(
      false,
    );
    expect(
      [...document.head.querySelectorAll('style')].some((s) =>
        s.textContent.includes('.global-styled {'),
      ),
    ).toBe(true);
  });

  it('shadow-dom: renders into a shadow root with its own styles', () => {
    const ref = mount(ShadowComponent);
    const root = ref.hostElement.shadowRoot as ShadowRoot;
    expect(root).not.toBeNull();
    expect($(root, 'p.shadowed').textContent).toBe('s');
    expect(root.querySelector('style')?.textContent).toContain('rgb(7, 8, 9)');
    expect(ref.hostElement.querySelector('p')).toBeNull();
  });
});

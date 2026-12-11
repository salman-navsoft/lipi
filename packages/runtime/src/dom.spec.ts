// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { effect, signal } from '@lipi-js/reactivity';
import { createOwner, disposeOwner, runWithOwner } from '@lipi-js/reactivity/internal';
import {
  bindAttribute,
  bindClass,
  bindClassMap,
  bindProperty,
  bindStyle,
  bindStyleMap,
  bindText,
  listen,
  template,
} from './index.js';

/** Counts DOM mutations made while `fn` runs. */
function mutations(target: Node, fn: () => void): number {
  const observer = new MutationObserver(() => undefined);
  observer.observe(target, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  fn();
  const count = observer.takeRecords().length;
  observer.disconnect();
  return count;
}

describe('template()', () => {
  it('returns the single root node, cloned on every call', () => {
    const make = template('<p class="a">Hi <b>there</b></p>');
    const a = make();
    const b = make();
    expect(a).not.toBe(b);
    expect((a as Element).outerHTML).toBe('<p class="a">Hi <b>there</b></p>');
    expect(a.ownerDocument).toBe(document);
  });

  it('returns a fragment for several roots', () => {
    const node = template('<a></a><b></b>')();
    expect(node.nodeType).toBe(Node.DOCUMENT_FRAGMENT_NODE);
    expect(node.childNodes).toHaveLength(2);
  });

  it('parses the HTML only once', () => {
    const spy = vi.spyOn(document, 'createElement');
    const make = template('<i></i>');
    make();
    make();
    make();
    expect(spy.mock.calls.filter(([tag]) => tag === 'template')).toHaveLength(1);
    spy.mockRestore();
  });

  it('puts an empty text node before a leading anchor comment', () => {
    const node = template('<!><p></p>')() as DocumentFragment;
    expect(node.firstChild?.nodeType).toBe(Node.TEXT_NODE);
    expect(node.firstChild?.textContent).toBe('');
    expect(node.childNodes[1]?.nodeType).toBe(Node.COMMENT_NODE);
  });
});

describe('bindings', () => {
  it('bindText writes only when the text changes', () => {
    const el = document.createElement('p');
    const text = el.appendChild(document.createTextNode(''));
    const s = signal<unknown>('a');
    bindText(text, () => s());
    expect(el.textContent).toBe('a');
    expect(
      mutations(el, () => {
        s.set('a');
      }),
    ).toBe(0);
    expect(
      mutations(el, () => {
        s.set('b');
      }),
    ).toBe(1);
    s.set(null);
    expect(el.textContent).toBe('');
    s.set(42);
    expect(el.textContent).toBe('42');
    expect(
      mutations(el, () => {
        s.set('42');
      }),
    ).toBe(0); // same text, different value
  });

  it('bindProperty sets DOM properties and skips identical values', () => {
    const input = document.createElement('input');
    const v = signal('x');
    bindProperty(input, 'value', () => v());
    expect(input.value).toBe('x');
    input.value = 'typed by user';
    v.set('x'); // unchanged binding value: the user's text is kept
    expect(input.value).toBe('typed by user');
    v.set('y');
    expect(input.value).toBe('y');
    const disabled = signal(false);
    bindProperty(input, 'disabled', () => disabled());
    disabled.set(true);
    expect(input.disabled).toBe(true);
  });

  it('bindAttribute sets, updates and removes attributes', () => {
    const el = document.createElement('div');
    const v = signal<unknown>('label');
    bindAttribute(el, 'aria-label', () => v());
    expect(el.getAttribute('aria-label')).toBe('label');
    expect(
      mutations(el, () => {
        v.set('label');
      }),
    ).toBe(0);
    v.set(3);
    expect(el.getAttribute('aria-label')).toBe('3');
    v.set(null);
    expect(el.hasAttribute('aria-label')).toBe(false);
    v.set(undefined);
    expect(
      mutations(el, () => {
        v.set(undefined);
      }),
    ).toBe(0);
  });

  it('bindClass toggles one class and keeps static classes', () => {
    const el = document.createElement('div');
    el.className = 'static';
    const on = signal<unknown>(1);
    bindClass(el, 'active', () => on());
    expect(el.className).toBe('static active');
    expect(
      mutations(el, () => {
        on.set('truthy');
      }),
    ).toBe(0);
    on.set(0);
    expect(el.className).toBe('static');
  });

  it('bindClassMap accepts strings, arrays and objects and only manages its own classes', () => {
    const el = document.createElement('div');
    el.className = 'static';
    const v = signal<unknown>('a b');
    bindClassMap(el, () => v());
    expect([...el.classList]).toEqual(['static', 'a', 'b']);
    v.set(['b', 'c']);
    expect([...el.classList]).toEqual(['static', 'b', 'c']);
    v.set({ c: true, d: 1, b: false });
    expect([...el.classList]).toEqual(['static', 'c', 'd']);
    v.set(null);
    expect([...el.classList]).toEqual(['static']);
  });

  it('bindStyle sets units, converts camelCase and removes empty values', () => {
    const el = document.createElement('div');
    const w = signal<unknown>(10);
    bindStyle(el, 'width', () => w(), 'px');
    const c = signal<unknown>('red');
    bindStyle(el, 'backgroundColor', () => c());
    expect(el.style.width).toBe('10px');
    expect(el.style.backgroundColor).toBe('red');
    w.set(null);
    expect(el.style.width).toBe('');
    expect(
      mutations(el, () => {
        c.set('red');
      }),
    ).toBe(0);
  });

  it('bindStyleMap applies objects and strings and removes stale properties', () => {
    const el = document.createElement('div');
    const v = signal<unknown>({ color: 'red', marginTop: '2px' });
    bindStyleMap(el, () => v());
    expect(el.style.color).toBe('red');
    expect(el.style.marginTop).toBe('2px');
    v.set('color: blue; padding: 1px');
    expect(el.style.color).toBe('blue');
    expect(el.style.marginTop).toBe('');
    expect(el.style.padding).toBe('1px');
  });
});

describe('listen()', () => {
  it('runs handlers batched and untracked, and removes them with the owner', () => {
    const button = document.createElement('button');
    const a = signal(0);
    const b = signal(0);
    const runs = vi.fn();
    effect(() => {
      runs(a() + b());
    });
    runs.mockClear();

    const owner = createOwner(null);
    const handler = vi.fn(() => {
      a.update((x) => x + 1);
      b.update((x) => x + 1);
    });
    runWithOwner(owner, () => listen(button, 'click', handler));
    button.click();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(runs).toHaveBeenCalledTimes(1); // two writes, one effect run

    disposeOwner(owner);
    button.click();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('returns a function that removes the listener early', () => {
    const el = document.createElement('div');
    const handler = vi.fn();
    const remove = listen(el, 'custom', handler);
    el.dispatchEvent(new Event('custom'));
    remove();
    remove();
    el.dispatchEvent(new Event('custom'));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('passes the event object', () => {
    const el = document.createElement('input');
    let seen: Event | undefined;
    listen(el, 'input', (e) => (seen = e));
    const event = new Event('input');
    el.dispatchEvent(event);
    expect(seen).toBe(event);
  });

  it('does not let signals read in handlers become dependencies of an outer effect', () => {
    const el = document.createElement('div');
    const s = signal(0);
    const outer = vi.fn();
    effect(() => {
      outer();
      el.dispatchEvent(new Event('x'));
    });
    listen(el, 'x', () => s());
    s.set(1);
    expect(outer).toHaveBeenCalledTimes(1);
  });
});

import { afterEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { signal } from '@lipi-js/reactivity';
import { createOwner, disposeOwner, runWithOwner, type Owner } from '@lipi-js/reactivity/internal';
import {
  bindClass,
  bindProperty,
  bindStyle,
  bindText,
  forBlock,
  listen,
  template,
} from './index.js';

let owner: Owner | null = null;

function mount(render: () => Node): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  owner = createOwner(null);
  container.appendChild(runWithOwner(owner, render));
  return container;
}

afterEach(() => {
  if (owner) disposeOwner(owner);
  owner = null;
  document.body.innerHTML = '';
});

describe('runtime in a real browser', () => {
  it('keeps an input and a signal in sync through real typing', async () => {
    const name = signal('Ada');
    const tpl = template('<div><input aria-label="name"><output> </output></div>');
    mount(() => {
      const div = tpl() as HTMLElement;
      const input = div.firstChild as HTMLInputElement;
      bindProperty(input, 'value', () => name());
      listen(input, 'input', (e) => {
        name.set((e.target as HTMLInputElement).value);
      });
      bindText((div.lastChild as HTMLElement).firstChild as Text, () => `Hello ${name()}`);
      return div;
    });
    const input = page.getByRole('textbox', { name: 'name' });
    await expect.element(input).toHaveValue('Ada');
    await userEvent.fill(input, 'Grace');
    expect(name()).toBe('Grace');
    await expect.element(page.getByText('Hello Grace')).toBeVisible();
  });

  it('applies style and class bindings that the browser computes', () => {
    const width = signal(120);
    const highlighted = signal(false);
    const tpl = template('<div style="height: 10px"></div>');
    const container = mount(() => {
      const div = tpl() as HTMLElement;
      bindStyle(div, 'width', () => width(), 'px');
      bindClass(div, 'hl', () => highlighted());
      return div;
    });
    const style = document.createElement('style');
    style.textContent = '.hl { outline: 3px solid rgb(255, 0, 0); }';
    document.head.appendChild(style);
    const div = container.firstChild as HTMLElement;
    expect(div.getBoundingClientRect().width).toBe(120);
    width.set(200);
    highlighted.set(true);
    expect(div.getBoundingClientRect().width).toBe(200);
    expect(getComputedStyle(div).outlineColor).toBe('rgb(255, 0, 0)');
    style.remove();
  });

  it('renders and reorders a 1,000-row keyed list', () => {
    const rows = signal(Array.from({ length: 1000 }, (_, i) => ({ id: i, label: `row ${i}` })));
    const table = template('<table><tbody><!></tbody></table>');
    const tr = template('<tr><td> </td></tr>');
    const container = mount(() => {
      const t = table() as HTMLTableElement;
      const tbody = t.firstChild as HTMLElement;
      forBlock(
        tbody.firstChild as Node,
        () => rows(),
        (r) => r.id,
        ({ item }) => {
          const row = tr() as HTMLElement;
          bindText((row.firstChild as HTMLElement).firstChild as Text, () => item().label);
          return row;
        },
      );
      return t;
    });
    const before = container.querySelectorAll('tr');
    expect(before).toHaveLength(1000);
    const next = [...rows()];
    [next[1], next[998]] = [next[998] as (typeof next)[number], next[1] as (typeof next)[number]];
    rows.set(next);
    const after = container.querySelectorAll('tr');
    expect(after[1]).toBe(before[998]);
    expect(after[998]).toBe(before[1]);
    expect(after[1]?.textContent).toBe('row 998');
  });
});

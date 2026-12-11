// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { effect, signal, type WritableSignal } from '@lipi-js/reactivity';
import { bindAttribute, bindText, forBlock, template } from './index.js';
import { longestIncreasingSubsequence } from './for.js';
import { countMutations, mount } from './test-utils.js';

interface Item {
  id: number;
  label: string;
}

const rowTpl = template('<li> </li>');
const listTpl = template('<ul><!></ul>');

function renderList(
  items: WritableSignal<Item[]>,
  options: { empty?: boolean; onRowCleanup?: (id: number) => void } = {},
) {
  return mount(() => {
    const ul = listTpl() as HTMLElement;
    forBlock(
      ul.firstChild as Node,
      () => items(),
      (item) => item.id,
      ({ item, index, count }) => {
        const li = rowTpl() as HTMLElement;
        bindText(li.firstChild as Text, () => item().label);
        bindAttribute(li, 'data-pos', () => `${index()}/${count()}`);
        if (options.onRowCleanup) {
          const id = item().id;
          const cb = options.onRowCleanup;
          effect((onCleanup) => {
            onCleanup(() => {
              cb(id);
            });
          });
        }
        return li;
      },
      options.empty ? () => template('<p>empty</p>')() : undefined,
    );
    return ul;
  });
}

const items = (...ids: number[]): Item[] => ids.map((id) => ({ id, label: `item ${id}` }));
const labels = (ul: Element): string[] =>
  [...ul.querySelectorAll('li')].map((li) => li.textContent);
const ul = (c: HTMLElement): HTMLElement => c.querySelector('ul') as HTMLElement;

describe('forBlock', () => {
  it('renders rows in order with index and count', () => {
    const list = signal(items(1, 2, 3));
    const { container } = renderList(list);
    expect(labels(ul(container))).toEqual(['item 1', 'item 2', 'item 3']);
    expect([...ul(container).querySelectorAll('li')].map((li) => li.dataset['pos'])).toEqual([
      '0/3',
      '1/3',
      '2/3',
    ]);
  });

  it('reuses rows by key and updates only what changed', () => {
    const list = signal(items(1, 2, 3));
    const { container } = renderList(list);
    const [li1, li2, li3] = ul(container).querySelectorAll('li');
    list.set([
      { id: 1, label: 'item 1' },
      { id: 2, label: 'renamed' },
      { id: 3, label: 'item 3' },
    ]);
    const after = ul(container).querySelectorAll('li');
    expect(after[0]).toBe(li1);
    expect(after[1]).toBe(li2);
    expect(after[2]).toBe(li3);
    expect(labels(ul(container))).toEqual(['item 1', 'renamed', 'item 3']);
  });

  it('appends and prepends without touching existing rows', () => {
    const list = signal(items(2, 3));
    const { container } = renderList(list);
    const existing = [...ul(container).querySelectorAll('li')];
    const append = countMutations(ul(container), () => {
      list.set(items(2, 3, 4));
    });
    expect(append.added).toBe(1);
    expect(append.removed).toBe(0);
    list.set(items(1, 2, 3, 4));
    const now = [...ul(container).querySelectorAll('li')];
    expect(now.slice(1, 3)).toEqual(existing);
    expect(labels(ul(container))).toEqual(['item 1', 'item 2', 'item 3', 'item 4']);
  });

  it('removes rows and disposes their scopes', () => {
    const cleanups: number[] = [];
    const list = signal(items(1, 2, 3, 4));
    const { container } = renderList(list, { onRowCleanup: (id) => cleanups.push(id) });
    list.set(items(1, 4));
    expect(labels(ul(container))).toEqual(['item 1', 'item 4']);
    expect(cleanups.sort()).toEqual([2, 3]);
  });

  it('swaps two rows of 1,000 with two moves', () => {
    const ids = Array.from({ length: 1000 }, (_, i) => i);
    const list = signal(items(...ids));
    const { container } = renderList(list);
    const swapped = [...ids];
    [swapped[1], swapped[998]] = [swapped[998] as number, swapped[1] as number];
    const m = countMutations(ul(container), () => {
      list.set(items(...swapped));
    });
    // Each move is a remove + insert of one row.
    expect(m.added).toBeLessThanOrEqual(2);
    expect(labels(ul(container))[1]).toBe('item 998');
    expect(labels(ul(container))[998]).toBe('item 1');
  });

  it('reverses with minimal moves and keeps row identity', () => {
    const list = signal(items(1, 2, 3, 4, 5));
    const { container } = renderList(list);
    const byLabel = new Map(
      [...ul(container).querySelectorAll('li')].map((li) => [li.textContent, li]),
    );
    const m = countMutations(ul(container), () => {
      list.set(items(5, 4, 3, 2, 1));
    });
    expect(labels(ul(container))).toEqual(['item 5', 'item 4', 'item 3', 'item 2', 'item 1']);
    for (const li of ul(container).querySelectorAll('li'))
      expect(byLabel.get(li.textContent)).toBe(li);
    expect(m.added).toBe(4); // one row stays, four move
  });

  it('clears everything with a single DOM operation when it owns the parent', () => {
    const list = signal(items(...Array.from({ length: 100 }, (_, i) => i)));
    const { container } = renderList(list);
    const m = countMutations(ul(container), () => {
      list.set([]);
    });
    expect(ul(container).querySelectorAll('li')).toHaveLength(0);
    expect(m.records).toBeLessThanOrEqual(2); // textContent = '' + re-append anchor
  });

  it('shows the @empty view for empty, null or undefined collections', () => {
    const list = signal<Item[]>([]);
    const { container } = renderList(list, { empty: true });
    expect(ul(container).textContent).toBe('empty');
    list.set(items(1));
    expect(ul(container).textContent).toBe('item 1');
    list.set(null as unknown as Item[]);
    expect(ul(container).textContent).toBe('empty');
  });

  it('accepts any iterable', () => {
    const set = signal(new Set(items(1, 2)));
    const { container } = mount(() => {
      const root = listTpl() as HTMLElement;
      forBlock(
        root.firstChild as Node,
        () => set(),
        (i) => i.id,
        ({ item }) => {
          const li = rowTpl() as HTMLElement;
          bindText(li.firstChild as Text, () => item().label);
          return li;
        },
      );
      return root;
    });
    expect(labels(ul(container))).toEqual(['item 1', 'item 2']);
  });

  it('rejects duplicate track keys', () => {
    const list = signal(items(1, 2));
    renderList(list);
    expect(() => {
      list.set(items(1, 1));
    }).toThrow(/LIPI-R101: Duplicate @for track key 1 at index 0 and 1/);
  });

  it('keeps @empty when the new list has duplicate keys', () => {
    const list = signal<Item[]>([]);
    const { container } = renderList(list, { empty: true });
    expect(container.textContent).toContain('empty');
    expect(() => {
      list.set(items(1, 1));
    }).toThrow(/LIPI-R101/);
    expect(container.textContent).toContain('empty');
  });

  it('leaves no untracked rows when a row throws while rendering', () => {
    const list = signal<(number | 'bad')[]>([1, 2, 3]);
    const cleanups: unknown[] = [];
    const { container } = mount(() => {
      const ul = listTpl() as HTMLElement;
      forBlock(
        ul.firstChild as Node,
        () => list(),
        (x) => x,
        ({ item }) => {
          if (item() === 'bad') throw new Error('bad row');
          const li = rowTpl() as HTMLElement;
          bindText(li.firstChild as Text, () => String(item()));
          const id = item();
          effect((onCleanup) => {
            onCleanup(() => cleanups.push(id));
          });
          return li;
        },
      );
      return ul;
    });
    const text = () => [...ul(container).querySelectorAll('li')].map((li) => li.textContent);
    expect(() => {
      list.set([1, 'bad', 4]);
    }).toThrow('bad row');
    // Every row of the failed pass is gone and disposed (4 was created before 'bad').
    expect(text()).toEqual([]);
    expect([...cleanups].sort()).toEqual([1, 2, 3, 4]);
    list.set([1]);
    expect(text()).toEqual(['1']);
    list.set([]);
    expect(text()).toEqual([]);
  });

  it('disposes every row when the parent scope is disposed', () => {
    const cleanups: number[] = [];
    const list = signal(items(1, 2, 3));
    const mounted = renderList(list, { onRowCleanup: (id) => cleanups.push(id) });
    mounted.dispose();
    expect(cleanups.sort()).toEqual([1, 2, 3]);
  });

  it('matches the expected order after random operations (seeded)', () => {
    let seed = 42;
    const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const cleanup = vi.fn();
    const list = signal(items(1, 2, 3));
    const { container } = renderList(list, { onRowCleanup: cleanup });
    let nextId = 10;
    for (let step = 0; step < 500; step++) {
      const current = [...list()];
      const op = Math.floor(rand() * 5);
      if (op === 0)
        current.splice(Math.floor(rand() * (current.length + 1)), 0, ...items(nextId++, nextId++));
      else if (op === 1 && current.length)
        current.splice(Math.floor(rand() * current.length), 1 + Math.floor(rand() * 3));
      else if (op === 2) current.sort(() => rand() - 0.5);
      else if (op === 3) current.reverse();
      else if (current.length) {
        // Same key, new object: the row must be kept and its label updated.
        const at = Math.floor(rand() * current.length);
        current[at] = { id: (current[at] as Item).id, label: `relabel ${step}` };
      }
      const unique = current;

      const before = new Map(
        [...ul(container).querySelectorAll('li')].map((li, i) => [list()[i]?.id, li]),
      );
      list.set(unique);
      const rendered = [...ul(container).querySelectorAll('li')];
      expect(
        rendered.map((li) => li.textContent),
        `step ${step}`,
      ).toEqual(unique.map((i) => i.label));
      unique.forEach((it, i) => {
        const old = before.get(it.id);
        if (old) expect(rendered[i], `step ${step}: row ${it.id} was recreated`).toBe(old);
        expect(rendered[i]?.dataset['pos']).toBe(`${i}/${unique.length}`);
      });
    }
    expect(cleanup.mock.calls.length).toBeGreaterThan(0);
  });
});

describe('longestIncreasingSubsequence', () => {
  it.each<[number[], number]>([
    [[], 0],
    [[5], 1],
    [[0, 1, 2, 3], 4],
    [[3, 2, 1, 0], 1],
    [[2, -1, 0, 3, 1, 4], 3],
    [[1, 0, 2, -1, 3], 3],
  ])('%j has an LIS of length %i', (seq, length) => {
    const lis = longestIncreasingSubsequence(seq);
    expect(lis.size).toBe(length);
    const values = [...lis].sort((a, b) => a - b).map((i) => seq[i] as number);
    for (let i = 1; i < values.length; i++)
      expect(values[i]).toBeGreaterThan(values[i - 1] as number);
    expect(values).not.toContain(-1);
  });
});

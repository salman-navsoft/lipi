// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { effect, signal } from '@lipi-js/reactivity';
import { bindText, ifBlock, switchBlock, template } from './index.js';
import { countMutations, mount, text } from './test-utils.js';

const pTpl = template('<p> </p>');
function p(content: () => unknown): Node {
  const el = pTpl() as HTMLParagraphElement;
  bindText(el.firstChild as Text, content);
  return el;
}

describe('ifBlock', () => {
  it('renders the first truthy branch, else the else branch', () => {
    const a = signal(false);
    const b = signal(false);
    const shell = template('<div><!></div>');
    const { container } = mount(() => {
      const root = shell() as HTMLElement;
      ifBlock(
        root.firstChild as Node,
        [
          { when: () => a(), render: () => p(() => 'A') },
          { when: () => b(), render: () => p(() => 'B') },
        ],
        () => p(() => 'else'),
      );
      return root;
    });
    expect(text(container)).toBe('else');
    b.set(true);
    expect(text(container)).toBe('B');
    a.set(true);
    expect(text(container)).toBe('A');
    a.set(false);
    b.set(false);
    expect(text(container)).toBe('else');
  });

  it('renders nothing when no branch matches and there is no else', () => {
    const show = signal(false);
    const shell = template('<div><!></div>');
    const { container } = mount(() => {
      const root = shell() as HTMLElement;
      ifBlock(root.firstChild as Node, [{ when: () => show(), render: () => p(() => 'yes') }]);
      return root;
    });
    expect(container.innerHTML).toBe('<div><!----></div>');
    show.set(true);
    expect(container.innerHTML).toBe('<div><p>yes</p><!----></div>');
    show.set(false);
    expect(container.innerHTML).toBe('<div><!----></div>');
  });

  it('keeps the same branch view (no DOM work) when the condition stays truthy', () => {
    const n = signal(1);
    const shell = template('<div><!></div>');
    const { container } = mount(() => {
      const root = shell() as HTMLElement;
      ifBlock(root.firstChild as Node, [
        { when: () => n() > 0, render: () => p(() => 'positive') },
      ]);
      return root;
    });
    const before = container.querySelector('p');
    expect(
      countMutations(container, () => {
        n.set(5);
      }).records,
    ).toBe(0);
    expect(container.querySelector('p')).toBe(before);
  });

  it('exposes the condition value to the branch (as alias) reactively', () => {
    const user = signal<{ name: string } | null>(null);
    const shell = template('<div><!></div>');
    const { container } = mount(() => {
      const root = shell() as HTMLElement;
      ifBlock(root.firstChild as Node, [
        { when: () => user(), render: (u) => p(() => (u() as { name: string }).name) },
      ]);
      return root;
    });
    user.set({ name: 'Ada' });
    const el = container.querySelector('p');
    expect(text(container)).toBe('Ada');
    user.set({ name: 'Grace' });
    expect(text(container)).toBe('Grace');
    expect(container.querySelector('p')).toBe(el); // same view, value updated
  });

  it('destroys the old branch scope (effects, cleanups) when switching', () => {
    const flag = signal(true);
    const source = signal(0);
    const cleanup = vi.fn();
    const runs = vi.fn();
    const shell = template('<div><!></div>');
    mount(() => {
      const root = shell() as HTMLElement;
      ifBlock(
        root.firstChild as Node,
        [
          {
            when: () => flag(),
            render: () => {
              effect((onCleanup) => {
                runs(source());
                onCleanup(cleanup);
              });
              return p(() => 'on');
            },
          },
        ],
        () => p(() => 'off'),
      );
      return root;
    });
    flag.set(false);
    expect(cleanup).toHaveBeenCalledTimes(1);
    source.set(1);
    expect(runs).toHaveBeenCalledTimes(1); // the branch effect is gone
  });

  it('only tracks conditions up to the first truthy one', () => {
    const a = signal(true);
    const b = signal(false);
    const evaluated = vi.fn(() => b());
    const shell = template('<div><!></div>');
    mount(() => {
      const root = shell() as HTMLElement;
      ifBlock(root.firstChild as Node, [
        { when: () => a(), render: () => p(() => 'A') },
        { when: evaluated, render: () => p(() => 'B') },
      ]);
      return root;
    });
    b.set(true);
    expect(evaluated).not.toHaveBeenCalled();
  });

  it('keeps nested blocks at the start of a view inside that view', () => {
    const outer = signal(true);
    const inner = signal(false);
    // The branch template starts with an anchor: template() adds a marker node.
    const branch = template('<!><span>tail</span>');
    const shell = template('<div><!></div>');
    const { container } = mount(() => {
      const root = shell() as HTMLElement;
      ifBlock(root.firstChild as Node, [
        {
          when: () => outer(),
          render: () => {
            const frag = branch();
            ifBlock(frag.childNodes[1] as Node, [
              { when: () => inner(), render: () => p(() => 'inner') },
            ]);
            return frag;
          },
        },
      ]);
      return root;
    });
    inner.set(true);
    expect(container.innerHTML).toBe('<div><p>inner</p><!----><span>tail</span><!----></div>');
    outer.set(false);
    // The whole outer view — including the nested content inserted at its start — is removed.
    expect(container.innerHTML).toBe('<div><!----></div>');
  });
});

describe('switchBlock', () => {
  it('renders the first case matching with ===, else the default', () => {
    const mode = signal<unknown>('a');
    const shell = template('<div><!></div>');
    const { container } = mount(() => {
      const root = shell() as HTMLElement;
      switchBlock(
        root.firstChild as Node,
        () => mode(),
        [
          { match: () => 'a', render: () => p(() => 'case a') },
          { match: () => 1, render: () => p(() => 'case 1') },
          { match: () => 'a', render: () => p(() => 'second a (never)') },
        ],
        () => p(() => 'default'),
      );
      return root;
    });
    expect(text(container)).toBe('case a');
    mode.set(1);
    expect(text(container)).toBe('case 1');
    mode.set('1'); // no type coercion
    expect(text(container)).toBe('default');
  });

  it('renders nothing without a default when nothing matches', () => {
    const mode = signal('x');
    const shell = template('<div><!></div>');
    const { container } = mount(() => {
      const root = shell() as HTMLElement;
      switchBlock(root.firstChild as Node, () => mode(), [
        { match: () => 'a', render: () => p(() => 'a') },
      ]);
      return root;
    });
    expect(text(container)).toBe('');
  });
});

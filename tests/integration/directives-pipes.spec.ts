// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createComponent, type ComponentRef } from '@lipi-js/runtime';
import {
  DirectivesComponent,
  BlockInjectorsComponent,
  LoopComponent,
  SiblingsComponent,
  PipesComponent,
  ProjectionComponent,
  Stats,
} from './fixtures/directives.js';

const refs: ComponentRef<object>[] = [];
function mount<T extends object>(type: new () => T): ComponentRef<T> {
  const ref = createComponent(type);
  document.body.appendChild(ref.hostElement);
  refs.push(ref);
  return ref;
}
const $ = (root: Element, sel: string): HTMLElement => {
  const el = root.querySelector<HTMLElement>(sel);
  if (el === null) throw new Error(`no ${sel}`);
  return el;
};
const text = (el: Element): string => el.textContent.replace(/\s+/g, ' ').trim();

afterEach(() => {
  for (const r of refs.splice(0)) r.destroy();
  document.body.innerHTML = '';
});

describe('attribute directives', () => {
  it('binds inputs, injects ElementRef and services, emits outputs, and is exported to refs', () => {
    const ref = mount(DirectivesComponent);
    const p = $(ref.hostElement, '#hl');
    expect(p.style.backgroundColor).toBe('rgb(0, 128, 0)');
    expect(text($(ref.hostElement, '#applied'))).toBe('rgb(0, 128, 0)');
    ref.instance.color.set(null);
    expect(p.style.backgroundColor).toBe('rgb(255, 255, 0)'); // from the injected service
    expect(ref.instance.log).toEqual(['rgb(0, 128, 0)', 'rgb(255, 255, 0)']);
  });
});

describe('structural directives from @lipi-js/common', () => {
  it('NgIf with else template and as-alias', () => {
    const ref = mount(DirectivesComponent);
    const box = $(ref.hostElement, '#if');
    expect(text(box)).toBe('nobody');
    ref.instance.user.set({ name: 'Ada' });
    expect(text(box)).toBe('Ada');
    const b = box.querySelector('b');
    ref.instance.user.set({ name: 'Grace' });
    expect(text(box)).toBe('Grace');
    expect(box.querySelector('b')).toBe(b); // same view, context updated
  });

  it('NgFor with index, last and trackBy keeps rows', () => {
    const ref = mount(DirectivesComponent);
    const list = $(ref.hostElement, '#for');
    const rows = () => [...list.querySelectorAll('li')].map((li) => li.textContent.trim());
    expect(rows()).toEqual(['0:a:false', '1:b:true']);
    const first = list.querySelector('li');
    ref.instance.items.set([
      { id: 2, label: 'b' },
      { id: 3, label: 'c' },
      { id: 1, label: 'a2' },
    ]);
    expect(rows()).toEqual(['0:b:false', '1:c:false', '2:a2:true']);
    expect(list.querySelectorAll('li')[2]).toBe(first);
  });

  it('NgClass and NgStyle', () => {
    const ref = mount(DirectivesComponent);
    const el = $(ref.hostElement, '#cls');
    expect([...el.classList]).toEqual(['on']);
    expect(el.style.width).toBe('10px');
    ref.instance.classes.set('x y');
    ref.instance.styles.set({ color: 'red' });
    expect([...el.classList]).toEqual(['x', 'y']);
    // Object keys apply in order, as in Angular.
    ref.instance.classes.set({ 'a b': true, a: false });
    expect([...el.classList]).toEqual(['b']);
    expect(el.style.width).toBe('');
    expect(el.style.color).toBe('red');
  });

  it('NgSwitch with cases and default (cases inject the parent switch)', () => {
    const ref = mount(DirectivesComponent);
    const box = $(ref.hostElement, '#switch');
    expect(text(box)).toBe('A');
    ref.instance.mode.set('b');
    expect(text(box)).toBe('B');
    ref.instance.mode.set('zzz');
    expect(text(box)).toBe('default');
    ref.instance.mode.set('c');
    expect(text(box)).toBe('C');
    // A destroyed matching case no longer counts: the default shows.
    ref.instance.withC.set(false);
    expect(text(box)).toBe('default');
  });

  it('NgTemplateOutlet renders a template ref with a reactive context', () => {
    const ref = mount(DirectivesComponent);
    const box = $(ref.hostElement, '#outlet');
    expect(text(box)).toBe('Hello Ada!');
    ref.instance.who.set('Grace');
    expect(text(box)).toBe('Hello Grace!');
  });

  it('ng-container renders no element of its own', () => {
    const ref = mount(DirectivesComponent);
    ref.instance.showGroup.set(true);
    const g1 = $(ref.hostElement, '#g1');
    expect(g1.parentElement).toBe(ref.hostElement); // no wrapper element
    expect(g1.nextElementSibling?.id).toBe('g2');
  });
});

describe('pipes', () => {
  it('formats with built-in pipes', () => {
    const ref = mount(PipesComponent);
    const h = ref.hostElement;
    expect(text($(h, '#upper'))).toBe('ADA');
    expect(text($(h, '#number'))).toBe('3.14');
    expect(text($(h, '#currency'))).toBe('€9.50');
    expect(text($(h, '#date'))).toBe('2026-12-02 07:05');
    ref.instance.name.set('grace');
    expect(text($(h, '#upper'))).toBe('GRACE');
  });

  it('memoizes pure pipes per usage site and supports arguments and chaining', () => {
    Stats.transforms = 0;
    const ref = mount(PipesComponent);
    const h = ref.hostElement;
    expect(text($(h, '#shout'))).toBe('ADA?');
    expect(text($(h, '#chain'))).toBe('ADA!');
    const before = Stats.transforms;
    ref.instance.price.set(1); // unrelated change: no re-transform
    expect(Stats.transforms).toBe(before);
    ref.instance.name.set('bob');
    expect(text($(h, '#shout'))).toBe('BOB?');
    expect(Stats.transforms).toBe(before + 3); // three usage sites of `shout`
  });

  it('re-runs impure pipes and destroys pipe instances with their view', () => {
    Stats.destroyed = 0;
    const ref = mount(PipesComponent);
    expect(text($(ref.hostElement, '#impure'))).toBe('3,2,1');
    ref.instance.show.set(false);
    expect(Stats.destroyed).toBe(1); // the pipe inside @if
    ref.destroy();
    expect(Stats.destroyed).toBe(3);
  });
});

describe('content projection', () => {
  it('distributes content into slots by selector, with a default slot', () => {
    const ref = mount(ProjectionComponent);
    const card = $(ref.hostElement, 'x-card');
    expect(text($(card, 'header'))).toBe('Title');
    expect($(card, 'section.body').querySelector('.content')).not.toBeNull();
    expect($(card, 'footer').querySelector('button.actions')).not.toBeNull();
  });

  it('keeps projected content bound to the parent', () => {
    const ref = mount(ProjectionComponent);
    const card = $(ref.hostElement, 'x-card');
    $(card, 'button.actions').click();
    expect(text($(card, '.content'))).toBe('Body 1');
    ref.instance.title.set('New');
    expect(text($(card, 'header'))).toBe('New');
  });

  it('keeps projected nodes (and their state) when the slot is hidden and shown again', () => {
    const ref = mount(ProjectionComponent);
    const card = $(ref.hostElement, 'x-card');
    const input = $(card, 'input.state') as HTMLInputElement;
    input.value = 'typed';
    ref.instance.open.set(false);
    expect(card.querySelector('input.state')).toBeNull();
    ref.instance.open.set(true);
    expect(card.querySelector('input.state')).toBe(input);
    expect(input.value).toBe('typed');
  });
});

describe('directives on the same element', () => {
  it('inject each other regardless of attribute order; skipSelf skips the element', () => {
    const ref = mount(SiblingsComponent);
    expect(text($(ref.hostElement, '#out'))).toBe('bound|static|true|true');
    ref.instance.v.set('changed');
    expect(text($(ref.hostElement, '#out'))).toBe('changed|static|true|true');
  });

  it('report injection cycles (LIPI-DI002)', () => {
    expect(() => mount(LoopComponent)).toThrow(
      /LIPI-DI002: Circular dependency: LoopA → LoopB → LoopA/,
    );
  });
});

describe('directives inside control-flow blocks', () => {
  it('inject directives of the enclosing elements', () => {
    const ref = mount(BlockInjectorsComponent);
    expect(text($(ref.hostElement, '#in-if'))).toBe('ancestor');
    expect(text($(ref.hostElement, '#in-for'))).toBe('ancestor');
  });
});

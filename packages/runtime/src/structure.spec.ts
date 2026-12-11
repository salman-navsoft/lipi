// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ElementRef, Injector, TemplateRef, ViewContainerRef, effect } from '@lipi-js/core';
import { createOwner, disposeOwner, runWithOwner } from '@lipi-js/reactivity/internal';
import { bindText, elementInjector, reactiveContext, template, templateRef } from './index.js';

const itemTpl = template('<li> </li>');

function setup() {
  const owner = createOwner(null);
  const ul = document.createElement('ul');
  const anchor = ul.appendChild(document.createComment(''));
  return runWithOwner(owner, () => {
    const tpl = templateRef<{ $implicit: string }>((ctx) => {
      const li = itemTpl() as HTMLElement;
      bindText(li.firstChild as Text, () => ctx.$implicit);
      return li;
    });
    const injector = elementInjector(anchor, new Injector([], null), {
      templateRef: tpl,
    });
    const vcr = injector.get(ViewContainerRef);
    return { owner, ul, anchor, tpl, vcr, injector };
  });
}
const texts = (ul: Element): string[] => [...ul.querySelectorAll('li')].map((li) => li.textContent);

describe('ViewContainerRef', () => {
  it('creates, inserts at an index, moves, detaches, removes and clears views', () => {
    const { ul, tpl, vcr } = setup();
    const a = vcr.createEmbeddedView(tpl, { $implicit: 'a' });
    vcr.createEmbeddedView(tpl, { $implicit: 'c' });
    const b = vcr.createEmbeddedView(tpl, { $implicit: 'b' }, 1);
    expect(texts(ul)).toEqual(['a', 'b', 'c']);
    expect(vcr.length).toBe(3);
    expect(vcr.indexOf(b)).toBe(1);
    vcr.move(a, 2);
    expect(texts(ul)).toEqual(['b', 'c', 'a']);
    const detached = vcr.detach(0);
    expect(texts(ul)).toEqual(['c', 'a']);
    vcr.insert(detached as never, 2);
    expect(texts(ul)).toEqual(['c', 'a', 'b']);
    expect(vcr.get(1)).toBe(a);
    vcr.remove(0);
    expect(texts(ul)).toEqual(['a', 'b']);
    vcr.clear();
    expect(texts(ul)).toEqual([]);
    expect(a.destroyed).toBe(true);
  });

  it('updates bindings when a view context property is assigned', () => {
    const { ul, tpl, vcr } = setup();
    const view = vcr.createEmbeddedView(tpl, { $implicit: 'x' });
    view.context.$implicit = 'y';
    expect(texts(ul)).toEqual(['y']);
    expect(view.rootNodes.map((n) => n.textContent)).toEqual(['y']);
  });

  it('is cleared with its scope and provides ElementRef/TemplateRef', () => {
    const { owner, ul, tpl, vcr, injector, anchor } = setup();
    vcr.createEmbeddedView(tpl, { $implicit: 'a' });
    expect(injector.get(ElementRef).nativeElement).toBe(anchor);
    expect(injector.get(TemplateRef)).toBe(tpl);
    disposeOwner(owner);
    expect(texts(ul)).toEqual([]);
    expect(injector.destroyed).toBe(true);
  });
});

describe('reactiveContext', () => {
  it('tracks reads and supports enumeration and assignment', () => {
    const ctx = reactiveContext<{ a: number; b?: number }>({ a: 1 });
    const seen: number[] = [];
    effect(() => seen.push(ctx.a));
    ctx.a = 2;
    Object.assign(ctx, { a: 3, b: 4 });
    expect(seen).toEqual([1, 2, 3]);
    expect(Object.keys(ctx).sort()).toEqual(['a', 'b']);
    expect({ ...ctx }).toEqual({ a: 3, b: 4 });
    expect('a' in ctx).toBe(true);
  });
});

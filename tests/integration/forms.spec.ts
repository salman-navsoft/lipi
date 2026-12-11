// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { FormControl } from '@lipi-js/forms';
import { createComponent, type ComponentRef } from '@lipi-js/runtime';
import {
  CustomControlComponent,
  DynamicFormComponent,
  ReactiveFormComponent,
  TemplateFormComponent,
} from './fixtures/forms.js';

const refs: ComponentRef<object>[] = [];
function mount<T extends object>(type: new () => T): ComponentRef<T> {
  const ref = createComponent(type);
  document.body.appendChild(ref.hostElement);
  refs.push(ref);
  return ref;
}
afterEach(() => {
  for (const r of refs.splice(0)) r.destroy();
  document.body.innerHTML = '';
});

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- callers pick the element type
const $ = <E extends HTMLElement = HTMLInputElement>(sel: string): E => {
  const el = document.querySelector<E>(sel);
  if (el === null) throw new Error(`no ${sel}`);
  return el;
};
/** Simulates typing: sets the value and fires `input`. */
function type(el: HTMLInputElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function change(el: HTMLElement): void {
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
function blur(el: HTMLElement): void {
  el.dispatchEvent(new Event('blur'));
}
const classes = (el: Element): string[] => [...el.classList].sort();
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('reactive forms', () => {
  it('writes initial values to every kind of element', () => {
    mount(ReactiveFormComponent);
    expect($('#name').value).toBe('Ada');
    expect($('#age').value).toBe('36');
    expect($('#agree').checked).toBe(false);
    expect($<HTMLSelectElement>('#color').selectedIndex).toBe(-1);
    expect([$('#size-s').checked, $('#size-m').checked]).toEqual([false, true]);
    const tags = [...$<HTMLSelectElement>('#tags').selectedOptions].map((o) => o.value);
    expect(tags).toEqual(['b']);
    expect($('#city').value).toBe('London');
    expect($('.phone').value).toBe('111');
    expect($('#solo').value).toBe('solo');
    expect($('form').hasAttribute('novalidate')).toBe(true);
  });

  it('updates the model from the view, with typed values', () => {
    const ref = mount(ReactiveFormComponent);
    const form = ref.instance.form;
    type($('#name'), 'Grace');
    type($('#age'), '');
    $('#agree').checked = true;
    change($('#agree'));
    const color = $<HTMLSelectElement>('#color');
    color.selectedIndex = 1;
    change(color);
    $('#size-s').checked = true;
    change($('#size-s'));
    const tags = $<HTMLSelectElement>('#tags');
    for (const o of tags.options) o.selected = o.value !== 'b';
    change(tags);
    type($('#city'), 'Paris');
    type($('.phone'), '222');
    expect(form.getRawValue()).toEqual({
      name: 'Grace',
      age: null,
      agree: true,
      color: { id: 2, label: 'Blue' },
      size: 's',
      tags: ['a', 'c'],
      address: { city: 'Paris' },
      phones: ['222'],
    });
    expect(form.dirty()).toBe(true);
    expect(form.get('address.city')?.dirty()).toBe(true);
  });

  it('updates the view from the model', () => {
    const ref = mount(ReactiveFormComponent);
    const { form, colors, phones } = ref.instance;
    form.patchValue({
      name: 'Linus',
      age: 7,
      agree: true,
      color: colors[0],
      size: 's',
      tags: ['a', 'c'],
    });
    expect($('#name').value).toBe('Linus');
    expect($('#age').value).toBe('7');
    expect($('#agree').checked).toBe(true);
    expect($<HTMLSelectElement>('#color').selectedOptions[0]?.textContent).toBe('Red');
    expect($('#size-s').checked).toBe(true);
    expect([...$<HTMLSelectElement>('#tags').selectedOptions].map((o) => o.value)).toEqual([
      'a',
      'c',
    ]);
    phones.push(new FormControl('333'));
    expect([...document.querySelectorAll<HTMLInputElement>('.phone')].map((p) => p.value)).toEqual([
      '111',
      '333',
    ]);
  });

  it('keeps what the user typed (no echo rewrite) and reflects status classes', () => {
    const ref = mount(ReactiveFormComponent);
    // A value that came from the view is not written back to it (writing
    // would move the caret, or replace text like "1." in a number input).
    const city = $('#city');
    const proto = Object.getPrototypeOf(city) as object;
    const native = Object.getOwnPropertyDescriptor(proto, 'value') as PropertyDescriptor;
    city.value = 'Rome';
    let writes = 0;
    Object.defineProperty(city, 'value', {
      configurable: true,
      get: () => native.get?.call(city) as string,
      set: (v: string) => {
        writes++;
        native.set?.call(city, v);
      },
    });
    city.dispatchEvent(new Event('input'));
    expect(ref.instance.form.get('address.city')?.value()).toBe('Rome');
    expect(writes).toBe(0);
    ref.instance.form.get('address.city')?.setValue('Oslo');
    expect(writes).toBe(1);
    const name = $('#name');
    expect(classes(name)).toEqual(['ng-pristine', 'ng-untouched', 'ng-valid']);
    type(name, 'x');
    blur(name);
    expect(classes(name)).toEqual(['ng-dirty', 'ng-invalid', 'ng-touched']);
    expect($('form').classList.contains('ng-invalid')).toBe(true);
    expect($('#address').classList.contains('ng-valid')).toBe(true);
  });

  it('submits (without reloading) and resets to the initial values', () => {
    const ref = mount(ReactiveFormComponent);
    type($('#name'), 'Grace');
    const event = new Event('submit', { bubbles: true, cancelable: true });
    $('form').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(ref.instance.submits).toEqual([expect.objectContaining({ name: 'Grace' })]);
    expect($('#state').textContent).toBe('true|true');
    $('form').dispatchEvent(new Event('reset', { cancelable: true }));
    expect($('#name').value).toBe('Ada');
    expect($('#state').textContent).toBe('true|false');
  });

  it('rebinds when the group or array changes shape', () => {
    const ref = mount(DynamicFormComponent);
    const items = () => [...document.querySelectorAll<HTMLInputElement>('input.item')];
    expect(items().map((i) => i.value)).toEqual(['a', 'b']);
    ref.instance.items.removeAt(0);
    expect(items().map((i) => i.value)).toEqual(['b']);
    type(items()[0] as HTMLInputElement, 'typed');
    expect(ref.instance.items.value()).toEqual(['typed']);
    ref.instance.form.setControl('email', new FormControl('new'));
    expect($('#email').value).toBe('new');
    type($('#email'), 'e@x');
    expect(ref.instance.form.value()['email']).toBe('e@x');
    ref.instance.form.addControl('late', new FormControl('later'));
    expect($('#late').value).toBe('later');
  });

  it('disables elements with their controls', () => {
    const ref = mount(ReactiveFormComponent);
    ref.instance.form.controls.name.disable();
    expect($('#name').disabled).toBe(true);
    expect(ref.instance.form.value().name).toBeUndefined();
    ref.instance.form.controls.name.enable();
    expect($('#name').disabled).toBe(false);
  });
});

describe('template-driven forms', () => {
  it('binds [(ngModel)] both ways and registers named controls in the form', async () => {
    const ref = mount(TemplateFormComponent);
    const c = ref.instance;
    expect($('#nick').value).toBe('li');
    type($('#email'), 'ada@example.org');
    expect(c.email()).toBe('ada@example.org');
    c.email.set('grace@example.org');
    expect($('#email').value).toBe('grace@example.org');
    type($('#nick'), 'lipi');
    expect(c.nick).toBe('lipi'); // plain field
    $('#news').checked = false;
    change($('#news'));
    expect(c.news()).toBe(false);
    $('form').dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(c.submitted()).toEqual({
      email: 'grace@example.org',
      nick: 'lipi',
      prefs: { news: false },
      lazy: '',
      onSubmit: '',
    });
  });

  it('resets [(ngModel)] models to their first values with the form', async () => {
    const ref = mount(TemplateFormComponent);
    await flush();
    type($('#email'), 'a@b.c');
    type($('#standalone'), 'kept');
    expect(ref.instance.email()).toBe('a@b.c');
    $('form').dispatchEvent(new Event('reset', { cancelable: true }));
    expect(ref.instance.email()).toBe('');
    expect($('#email').value).toBe('');
    expect(ref.instance.news()).toBe(true);
    // Standalone controls are not part of the form.
    expect(ref.instance.free()).toBe('kept');
    expect($('#standalone').value).toBe('kept');
  });

  it('applies validator directives reactively and exposes state through #ref', () => {
    const ref = mount(TemplateFormComponent);
    const state = () => $('#form-state').textContent;
    expect(state()).toBe('false|false'); // email is required
    type($('#email'), 'nope');
    expect(document.querySelector('#email-error')).toBeNull(); // not touched yet
    blur($('#email'));
    expect($('#email-error').textContent).toBe('Invalid email');
    type($('#email'), 'a@b.co');
    expect(document.querySelector('#email-error')).toBeNull();
    expect(state()).toBe('false|true'); // nick 'li' < minlength 3
    ref.instance.min.set(2);
    expect(state()).toBe('true|true');
  });

  it('disables through [disabled], leaving the control out of the value', () => {
    const ref = mount(TemplateFormComponent);
    expect($('#locked').disabled).toBe(true);
    expect($('#locked').value).toBe('fixed');
    ref.instance.locked.set(false);
    expect($('#locked').disabled).toBe(false);
  });

  it('waits for IME composition (e.g. Devanagari input) to end before updating', () => {
    const ref = mount(TemplateFormComponent);
    const input = $('#standalone');
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    type(input, 'ल');
    type(input, 'लि');
    expect(ref.instance.free()).toBe('x');
    input.value = 'लिपि';
    input.dispatchEvent(new CompositionEvent('compositionend'));
    expect(ref.instance.free()).toBe('लिपि');
  });

  it('commits updateOn: submit values when the form is submitted', () => {
    const ref = mount(TemplateFormComponent);
    type($('#on-submit'), 'pending');
    blur($('#on-submit'));
    expect(ref.instance.onSubmit()).toBe('');
    $('form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(ref.instance.onSubmit()).toBe('pending');
  });

  it('supports standalone controls and updateOn: blur', () => {
    const ref = mount(TemplateFormComponent);
    type($('#standalone'), 'y');
    expect(ref.instance.free()).toBe('y');
    type($('#lazy'), 'later');
    expect(ref.instance.lazy()).toBe('');
    blur($('#lazy'));
    expect(ref.instance.lazy()).toBe('later');
  });
});

describe('custom controls (ControlValueAccessor components)', () => {
  it('connects ngModel and formControl to a component provided as NG_VALUE_ACCESSOR', () => {
    const ref = mount(CustomControlComponent);
    const stars = (id: string) =>
      [...document.querySelectorAll(`#${id} .star`)] as HTMLButtonElement[];
    const lit = (id: string) => stars(id).filter((s) => s.classList.contains('on')).length;
    expect(lit('model')).toBe(2);
    expect(lit('reactive')).toBe(1);
    stars('model')[2]?.click();
    expect(ref.instance.rating()).toBe(3);
    expect($('#rating').textContent).toBe('3|true');
    ref.instance.control.setValue(2);
    expect(lit('reactive')).toBe(2);
    ref.instance.control.disable();
    expect(stars('reactive').every((s) => s.disabled)).toBe(true);
    expect($('#model').classList.contains('ng-touched')).toBe(true);
  });
});

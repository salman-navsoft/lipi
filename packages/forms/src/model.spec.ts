import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { computed, effect, signal } from '@lipi-js/core';
import {
  FormArray,
  FormControl,
  FormGroup,
  type AbstractControl,
  type AsyncValidatorFn,
  type ValidationErrors,
} from './model.js';
import { Validators } from './validators.js';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('FormControl', () => {
  it('holds a value in a signal and validates it reactively', () => {
    const name = new FormControl('', Validators.required);
    const seen: string[] = [];
    const stop = effect(() => {
      seen.push(`${name.value()}:${name.status()}`);
    });
    expect(name.errors()).toEqual({ required: true });
    expect(name.invalid()).toBe(true);
    name.setValue('Ada');
    expect(name.valid()).toBe(true);
    expect(name.errors()).toBeNull();
    expect(seen).toEqual([':INVALID', 'Ada:VALID']);
    stop.destroy();
  });

  it('accepts validators as an options object, and can change them', () => {
    const age = new FormControl<number | null>(5, { validators: [Validators.min(10)] });
    expect(age.errors()).toEqual({ min: { min: 10, actual: 5 } });
    age.addValidators(Validators.max(3));
    expect(age.errors()).toEqual({ min: { min: 10, actual: 5 }, max: { max: 3, actual: 5 } });
    expect(age.hasValidator(Validators.required)).toBe(false);
    age.clearValidators();
    expect(age.valid()).toBe(true);
    age.setValidators(Validators.required);
    age.setValue(null);
    expect(age.hasError('required')).toBe(true);
    age.removeValidators(Validators.required);
    expect(age.valid()).toBe(true);
  });

  it('tracks validators that read other signals', () => {
    const limit = signal(3);
    const c = new FormControl('abcd', (control) =>
      String(control.value()).length > limit() ? { tooLong: true } : null,
    );
    expect(c.invalid()).toBe(true);
    limit.set(10);
    expect(c.valid()).toBe(true);
  });

  it('tracks touched and dirty, and resets to the initial value', () => {
    const c = new FormControl('a');
    expect([c.touched(), c.untouched(), c.dirty(), c.pristine()]).toEqual([
      false,
      true,
      false,
      true,
    ]);
    c.markAsTouched();
    c.markAsDirty();
    c.setValue('b');
    expect([c.touched(), c.dirty()]).toEqual([true, true]);
    c.reset();
    expect([c.value(), c.touched(), c.dirty()]).toEqual(['a', false, false]);
    c.reset('z');
    expect(c.value()).toBe('z');
    expect(c.defaultValue).toBe('a');
    expect(c.getRawValue()).toBe('z');
  });

  it('is DISABLED without errors while disabled', () => {
    const c = new FormControl('', Validators.required);
    c.disable();
    expect([c.status(), c.errors(), c.disabled(), c.enabled()]).toEqual([
      'DISABLED',
      null,
      true,
      false,
    ]);
    c.enable();
    expect(c.status()).toBe('INVALID');
  });
});

describe('async validators', () => {
  /** A validator whose runs resolve when the test says so. */
  function controlled() {
    const runs: {
      value: unknown;
      signal: AbortSignal;
      resolve: (e: ValidationErrors | null) => void;
    }[] = [];
    const validator: AsyncValidatorFn = (control, signal) =>
      new Promise((resolve) => runs.push({ value: control.value(), signal, resolve }));
    return { runs, validator };
  }

  it('is PENDING while running, then applies the result', async () => {
    const { runs, validator } = controlled();
    const c = new FormControl('taken', null, validator);
    expect(c.status()).toBe('PENDING');
    runs[0]?.resolve({ taken: true });
    await flush();
    expect(c.status()).toBe('INVALID');
    expect(c.errors()).toEqual({ taken: true });
  });

  it('aborts stale runs and ignores their results', async () => {
    const { runs, validator } = controlled();
    const c = new FormControl('a', null, validator);
    c.setValue('b');
    expect(runs.map((r) => [r.value, r.signal.aborted])).toEqual([
      ['a', true],
      ['b', false],
    ]);
    runs[0]?.resolve({ stale: true });
    runs[1]?.resolve(null);
    await flush();
    expect(c.status()).toBe('VALID');
  });

  it('does not run while sync validators fail or the control is disabled', () => {
    const { runs, validator } = controlled();
    const c = new FormControl('', Validators.required, validator);
    expect(runs).toHaveLength(0);
    expect(c.status()).toBe('INVALID');
    c.disable();
    c.setValue('x');
    expect(runs).toHaveLength(0);
    c.enable();
    expect(runs).toHaveLength(1);
  });

  it('turns a rejected validator into an asyncValidator error', async () => {
    const c = new FormControl('x', null, () => Promise.reject(new Error('offline')));
    await flush();
    expect(c.status()).toBe('INVALID');
    expect(c.getError('asyncValidator')).toBeInstanceOf(Error);
  });

  it('makes parents PENDING and re-runs their validators when children change', async () => {
    const { runs, validator } = controlled();
    const child = new FormControl('a');
    const group = new FormGroup({ child }, { asyncValidators: validator });
    expect(group.pending()).toBe(true);
    child.setValue('b');
    expect(runs).toHaveLength(2);
    expect(runs[0]?.signal.aborted).toBe(true);
    runs[1]?.resolve(null);
    await flush();
    expect(group.valid()).toBe(true);
    const slowChild = new FormControl('x', null, controlled().validator);
    const outer = new FormGroup({ slowChild });
    expect(outer.status()).toBe('PENDING');
  });

  it("doesn't run a group's async validators while a child is invalid", () => {
    const { runs, validator } = controlled();
    const child = new FormControl('', Validators.required);
    const group = new FormGroup({ child }, { asyncValidators: validator });
    expect(runs).toHaveLength(0);
    expect(group.status()).toBe('INVALID');
    child.setValue('ok');
    expect(runs).toHaveLength(1);
    expect(group.pending()).toBe(true);
  });
});

describe('FormGroup', () => {
  const make = () =>
    new FormGroup({
      name: new FormControl('Ada', Validators.required),
      address: new FormGroup({
        city: new FormControl('London'),
        zip: new FormControl('', Validators.pattern('[0-9]{5}')),
      }),
    });

  it('derives value and status from its children', () => {
    const form = make();
    expect(form.value()).toEqual({ name: 'Ada', address: { city: 'London', zip: '' } });
    expect(form.valid()).toBe(true);
    form.get('address.zip')?.setValue('12');
    expect(form.invalid()).toBe(true);
    expect(form.errors()).toBeNull(); // the group's own errors
    expect(form.hasError('pattern', 'address.zip')).toBe(true);
    expect(form.getError('pattern', ['address', 'zip'])).toEqual({
      requiredPattern: '^(?:[0-9]{5})$',
      actualValue: '12',
    });
    expect(form.get('missing.path')).toBeNull();
    expect(form.get('')).toBeNull();
    expect(form.get('address')?.parent).toBe(form);
    expect(form.get('address.city')?.root).toBe(form);
  });

  it('is typed after its controls', () => {
    const form = make();
    expectTypeOf(form.getRawValue()).toEqualTypeOf<{
      name: string;
      address: { city: string; zip: string };
    }>();
    expectTypeOf(form.controls.name).toEqualTypeOf<FormControl<string>>();
    expectTypeOf(form.value()).toEqualTypeOf<
      Partial<{ name: string; address: Partial<{ city: string; zip: string }> }>
    >();
  });

  it('setValue requires every key; patchValue and reset take some', () => {
    const form = make();
    expect(() => {
      form.setValue({ name: 'x' } as never);
    }).toThrow(/LIPI-F002.*'address'/);
    expect(() => {
      form.setValue({ name: 'x', address: { city: 'a', zip: '1' }, extra: 1 } as never);
    }).toThrow(/LIPI-F002.*'extra'/);
    form.setValue({ name: 'Grace', address: { city: 'NYC', zip: '10001' } });
    expect(form.value()).toEqual({ name: 'Grace', address: { city: 'NYC', zip: '10001' } });
    form.patchValue({ address: { zip: '99999' } });
    expect(form.getRawValue().address).toEqual({ city: 'NYC', zip: '99999' });
    form.get('name')?.markAsDirty();
    form.reset({ name: 'Reset' });
    expect(form.getRawValue()).toEqual({ name: 'Reset', address: { city: 'London', zip: '' } });
    expect(form.dirty()).toBe(false);
  });

  it('leaves disabled children out of value but not out of getRawValue', () => {
    const form = make();
    form.get('name')?.disable();
    expect(form.value()).toEqual({ address: { city: 'London', zip: '' } });
    expect(form.getRawValue().name).toBe('Ada');
    form.disable();
    expect(form.status()).toBe('DISABLED');
    expect(form.value()).toEqual({ name: 'Ada', address: { city: 'London', zip: '' } });
    form.get('address')?.enable();
    expect(form.status()).toBe('VALID');
    expect(form.contains('address')).toBe(true);
    expect(form.contains('name')).toBe(false);
  });

  it('combines touched and dirty from descendants', () => {
    const form = make();
    form.get('address.city')?.markAsTouched();
    expect(form.touched()).toBe(true);
    form.markAsUntouched();
    expect(form.get('address.city')?.touched()).toBe(false);
    form.markAllAsTouched();
    expect(form.get('address.zip')?.touched()).toBe(true);
    form.get('name')?.markAsDirty();
    expect(form.dirty()).toBe(true);
    form.markAsPristine();
    expect(form.get('name')?.dirty()).toBe(false);
  });

  it('clears ancestors that were only touched or dirty as a whole (as in Angular)', () => {
    const form = make();
    form.markAllAsTouched();
    for (const c of form.childControls()) c.markAsUntouched();
    expect(form.touched()).toBe(false);
    form.markAllAsTouched();
    form.get('address.city')?.markAsUntouched();
    expect(form.touched()).toBe(true); // other descendants are still touched
    form.markAsDirty();
    form.get('name')?.markAsDirty();
    form.get('name')?.markAsPristine();
    expect(form.dirty()).toBe(false);
  });

  it('adds, replaces and removes controls reactively', () => {
    const form = new FormGroup<Record<string, AbstractControl>>({});
    const keys = computed(() => Object.keys(form.value()));
    form.addControl('a', new FormControl(1));
    form.addControl('a', new FormControl(2)); // ignored: exists
    expect(form.value()).toEqual({ a: 1 });
    const b = new FormControl(3);
    form.setControl('a', b);
    expect(form.value()).toEqual({ a: 3 });
    expect(keys()).toEqual(['a']);
    form.removeControl('a');
    expect(keys()).toEqual([]);
    expect(b.parent).toBeNull();
    const shared = new FormControl(0);
    form.addControl('x', shared);
    expect(() => new FormGroup({ y: shared })).toThrow(/LIPI-F001/);
  });

  it('runs group validators over child values (cross-field)', () => {
    const match = (g: AbstractControl): ValidationErrors | null => {
      const v = g.value() as { pw?: string; confirm?: string };
      return v.pw === v.confirm ? null : { mismatch: true };
    };
    const form = new FormGroup({ pw: new FormControl('a'), confirm: new FormControl('b') }, match);
    expect(form.errors()).toEqual({ mismatch: true });
    form.controls.confirm.setValue('a');
    expect(form.valid()).toBe(true);
  });
});

describe('FormArray', () => {
  it('manages an ordered list of controls', () => {
    const tags = new FormArray(
      [new FormControl('a'), new FormControl('b')],
      Validators.minLength(2),
    );
    expect(tags.value()).toEqual(['a', 'b']);
    expect(tags.length()).toBe(2);
    tags.push(new FormControl('c'));
    tags.insert(0, new FormControl('z'));
    expect(tags.value()).toEqual(['z', 'a', 'b', 'c']);
    expect(tags.at(-1).value()).toBe('c');
    expect(() => tags.at(10)).toThrow(/LIPI-F003/);
    tags.removeAt(0);
    tags.setControl(0, new FormControl('A'));
    expect(tags.value()).toEqual(['A', 'b', 'c']);
    expect(tags.get([1])?.value()).toBe('b');
    expect(tags.get('2')?.value()).toBe('c');
    tags.clear();
    expect(tags.errors()).toBeNull(); // empty: minLength passes empty values
    expect(tags.valid()).toBe(true);
  });

  it('sets, patches, resets and validates its children', () => {
    const list = new FormArray([new FormControl('', Validators.required), new FormControl('x')]);
    expect(list.invalid()).toBe(true);
    expect(() => {
      list.setValue(['a']);
    }).toThrow(/LIPI-F002/);
    list.setValue(['a', 'b']);
    expect(list.valid()).toBe(true);
    list.patchValue(['p']);
    expect(list.value()).toEqual(['p', 'b']);
    list.at(1).disable();
    expect(list.value()).toEqual(['p']);
    expect(list.getRawValue()).toEqual(['p', 'b']);
    list.reset();
    expect(list.getRawValue()).toEqual(['', 'x']);
  });

  it('only re-runs async validators of affected ancestors', () => {
    const validator = vi.fn(() => Promise.resolve(null));
    const item = new FormControl('a');
    new FormGroup({ list: new FormArray([item]) }, { asyncValidators: validator });
    expect(validator).toHaveBeenCalledTimes(1);
    item.setValue('b');
    expect(validator).toHaveBeenCalledTimes(2);
    item.setValue('c', { onlySelf: true });
    expect(validator).toHaveBeenCalledTimes(2);
  });
});

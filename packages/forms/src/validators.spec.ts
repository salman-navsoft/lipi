import { describe, expect, it } from 'vitest';
import { FormControl, type ValidatorFn } from './model.js';
import { Validators } from './validators.js';

const check = (validator: ValidatorFn, value: unknown) => validator(new FormControl(value));

describe('Validators', () => {
  it('required / requiredTrue', () => {
    for (const empty of [null, undefined, '', []]) {
      expect(check(Validators.required, empty)).toEqual({ required: true });
    }
    for (const filled of [0, false, ' ', ['a'], {}])
      expect(check(Validators.required, filled)).toBeNull();
    expect(check(Validators.requiredTrue, true)).toBeNull();
    expect(check(Validators.requiredTrue, false)).toEqual({ required: true });
    expect(check(Validators.requiredTrue, 'true')).toEqual({ required: true });
  });

  it('email', () => {
    for (const ok of ['a@b', 'first.last+tag@sub.example.org', '', null]) {
      expect(check(Validators.email, ok), String(ok)).toBeNull();
    }
    for (const bad of ['a', 'a@', '@b', 'a@b..c', 'a b@c', 'a@-b', 42, `${'x'.repeat(250)}@b.cc`]) {
      expect(check(Validators.email, bad), String(bad)).toEqual({ email: true });
    }
  });

  it('min / max (numbers and numeric strings; empty and NaN pass)', () => {
    expect(check(Validators.min(3), 2)).toEqual({ min: { min: 3, actual: 2 } });
    expect(check(Validators.min(3), '2')).toEqual({ min: { min: 3, actual: 2 } });
    expect(check(Validators.min(3), 3)).toBeNull();
    expect(check(Validators.max(3), 4)).toEqual({ max: { max: 3, actual: 4 } });
    expect(check(Validators.max(3), '')).toBeNull();
    expect(check(Validators.max(3), 'abc')).toBeNull();
    expect(check(Validators.min(1), '  ')).toBeNull(); // blank, not 0
  });

  it('minLength / maxLength (strings, arrays, sets)', () => {
    expect(check(Validators.minLength(3), 'ab')).toEqual({
      minlength: { requiredLength: 3, actualLength: 2 },
    });
    expect(check(Validators.minLength(3), '')).toBeNull();
    expect(check(Validators.minLength(2), ['a'])).not.toBeNull();
    expect(check(Validators.minLength(2), 5)).toBeNull();
    expect(check(Validators.maxLength(2), 'abc')).toEqual({
      maxlength: { requiredLength: 2, actualLength: 3 },
    });
    expect(check(Validators.maxLength(1), new Set([1, 2]))).not.toBeNull();
  });

  it('pattern: strings match the whole value; RegExps are used as given', () => {
    expect(check(Validators.pattern('[a-z]+'), 'abc')).toBeNull();
    expect(check(Validators.pattern('[a-z]+'), 'abc1')).toEqual({
      pattern: { requiredPattern: '^(?:[a-z]+)$', actualValue: 'abc1' },
    });
    expect(check(Validators.pattern('a|b'), 'ab')).not.toBeNull(); // the alternation is anchored too
    expect(check(Validators.pattern(/[0-9]/), 'x1y')).toBeNull();
    const global = Validators.pattern(/a/g);
    expect([check(global, 'a'), check(global, 'a')]).toEqual([null, null]); // lastIndex is reset
    expect(check(Validators.pattern('x'), '')).toBeNull();
    expect(check(Validators.pattern('[0-9]+'), 42)).toBeNull();
  });

  it('compose merges errors and ignores missing validators', () => {
    const v = Validators.compose([Validators.required, null, Validators.minLength(3)]);
    expect(v?.(new FormControl(''))).toEqual({ required: true });
    expect(v?.(new FormControl('ab'))).toEqual({
      minlength: { requiredLength: 3, actualLength: 2 },
    });
    expect(Validators.compose([null, undefined])).toBeNull();
    expect(Validators.nullValidator()).toBeNull();
  });
});

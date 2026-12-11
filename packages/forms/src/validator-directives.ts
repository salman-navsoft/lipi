/**
 * Validator directives for templates (`required`, `minlength`, …). They work
 * with `ngModel`, `formControlName` and `[formControl]`, and update the
 * control's validity when their inputs change.
 */
import { Directive, forwardRef, InjectionToken, input } from '@lipi-js/core';
import type { AbstractControl, AsyncValidatorFn, ValidationErrors, ValidatorFn } from './model.js';
import { Validators } from './validators.js';

/** Implemented by validator directives. */
export interface Validator {
  validate(control: AbstractControl): ValidationErrors | null;
}

/** Implemented by async validator directives; `signal` aborts when the run is superseded. */
export interface AsyncValidator {
  validate(control: AbstractControl, signal: AbortSignal): Promise<ValidationErrors | null>;
}

/** Multi token: validators on a control's element. */
export const NG_VALIDATORS = new InjectionToken<readonly (Validator | ValidatorFn)[]>(
  'NG_VALIDATORS',
);
/** Multi token: async validators on a control's element. */
export const NG_ASYNC_VALIDATORS = new InjectionToken<
  readonly (AsyncValidator | AsyncValidatorFn)[]
>('NG_ASYNC_VALIDATORS');

/** As a ValidatorFn. */
export function toValidatorFn(v: Validator | ValidatorFn): ValidatorFn {
  return typeof v === 'function' ? v : (control) => v.validate(control);
}

export function toAsyncValidatorFn(v: AsyncValidator | AsyncValidatorFn): AsyncValidatorFn {
  return typeof v === 'function' ? v : (control, signal) => v.validate(control, signal);
}

/** `''` (the bare attribute), true and 'true' enable a boolean attribute. */
function enabled(value: boolean | string | null | undefined): boolean {
  return value === '' || value === true || value === 'true';
}

function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isNaN(n) ? null : n;
}

// Selectors are string literals: the compiler reads them statically.

/** `required` (not on checkboxes; see CheckboxRequiredValidator). */
@Directive({
  selector:
    ':not([type=checkbox])[required][ngModel],:not([type=checkbox])[required][formControlName],:not([type=checkbox])[required][formControl]',
  providers: [
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => RequiredValidator), multi: true },
  ],
})
export class RequiredValidator implements Validator {
  readonly required = input<boolean | string | null | undefined>('');
  validate(control: AbstractControl): ValidationErrors | null {
    return enabled(this.required()) ? Validators.required(control) : null;
  }
}

/** `required` on a checkbox: it must be checked. */
@Directive({
  selector:
    'input[type=checkbox][required][ngModel],input[type=checkbox][required][formControlName],input[type=checkbox][required][formControl]',
  providers: [
    {
      provide: NG_VALIDATORS,
      useExisting: forwardRef(() => CheckboxRequiredValidator),
      multi: true,
    },
  ],
})
export class CheckboxRequiredValidator implements Validator {
  readonly required = input<boolean | string | null | undefined>('');
  validate(control: AbstractControl): ValidationErrors | null {
    return enabled(this.required()) ? Validators.requiredTrue(control) : null;
  }
}

/** `email`: the value must be an email address. */
@Directive({
  selector: '[email][ngModel],[email][formControlName],[email][formControl]',
  providers: [
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => EmailValidator), multi: true },
  ],
})
export class EmailValidator implements Validator {
  readonly email = input<boolean | string | null | undefined>('');
  validate(control: AbstractControl): ValidationErrors | null {
    return enabled(this.email()) ? Validators.email(control) : null;
  }
}

/** `minlength`: a non-empty string, array, set or map must have at least this length. */
@Directive({
  selector: '[minlength][ngModel],[minlength][formControlName],[minlength][formControl]',
  providers: [
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => MinLengthValidator), multi: true },
  ],
})
export class MinLengthValidator implements Validator {
  readonly minlength = input<number | string | null>(null);
  validate(control: AbstractControl): ValidationErrors | null {
    const n = toNumber(this.minlength());
    return n === null ? null : Validators.minLength(n)(control);
  }
}

/** `maxlength`: a string, array, set or map must have at most this length. */
@Directive({
  selector: '[maxlength][ngModel],[maxlength][formControlName],[maxlength][formControl]',
  providers: [
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => MaxLengthValidator), multi: true },
  ],
})
export class MaxLengthValidator implements Validator {
  readonly maxlength = input<number | string | null>(null);
  validate(control: AbstractControl): ValidationErrors | null {
    const n = toNumber(this.maxlength());
    return n === null ? null : Validators.maxLength(n)(control);
  }
}

/** `pattern`: matches the whole value, like the HTML attribute. */
@Directive({
  selector: '[pattern][ngModel],[pattern][formControlName],[pattern][formControl]',
  providers: [
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => PatternValidator), multi: true },
  ],
})
export class PatternValidator implements Validator {
  readonly pattern = input<string | RegExp | null>(null);
  validate(control: AbstractControl): ValidationErrors | null {
    const pattern = this.pattern();
    return pattern === null || pattern === '' ? null : Validators.pattern(pattern)(control);
  }
}

/** `min` on `<input type="number">` (and other number controls). */
@Directive({
  selector:
    'input[type=number][min][ngModel],input[type=number][min][formControlName],input[type=number][min][formControl]',
  providers: [{ provide: NG_VALIDATORS, useExisting: forwardRef(() => MinValidator), multi: true }],
})
export class MinValidator implements Validator {
  readonly min = input<number | string | null>(null);
  validate(control: AbstractControl): ValidationErrors | null {
    const n = toNumber(this.min());
    return n === null ? null : Validators.min(n)(control);
  }
}

/** `max` on `<input type="number">`: the number must not be above `max`. */
@Directive({
  selector:
    'input[type=number][max][ngModel],input[type=number][max][formControlName],input[type=number][max][formControl]',
  providers: [{ provide: NG_VALIDATORS, useExisting: forwardRef(() => MaxValidator), multi: true }],
})
export class MaxValidator implements Validator {
  readonly max = input<number | string | null>(null);
  validate(control: AbstractControl): ValidationErrors | null {
    const n = toNumber(this.max());
    return n === null ? null : Validators.max(n)(control);
  }
}

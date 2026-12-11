/**
 * Built-in validators. Empty values (null, undefined, '' and empty arrays)
 * pass every validator except `required` and `requiredTrue`, so optional
 * fields are only checked when filled in.
 */
import type { AbstractControl, ValidationErrors, ValidatorFn } from './model.js';
import { mergeErrors } from './model.js';

function isEmpty(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
}

function lengthOf(value: unknown): number | null {
  if (typeof value === 'string' || Array.isArray(value)) return value.length;
  if (value instanceof Set || value instanceof Map) return value.size;
  return null;
}

function toNumber(value: unknown): number | null {
  if (isEmpty(value)) return null;
  // `Number('  ')` is 0: blank text is no number (the required validator handles it).
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isNaN(n) ? null : n;
}

/**
 * Close to the WHATWG `<input type="email">` rule: a local part, `@`, and
 * dot-separated labels of letters, digits and hyphens.
 */
const EMAIL =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

/** Built-in validator functions; empty values pass all except `required` and `requiredTrue`. */
export const Validators = {
  /** `{ required: true }` when the value is empty. */
  required: (control: AbstractControl): ValidationErrors | null => {
    return isEmpty(control.value()) ? { required: true } : null;
  },

  /** `{ required: true }` unless the value is `true` (for checkboxes). */
  requiredTrue: (control: AbstractControl): ValidationErrors | null => {
    return control.value() === true ? null : { required: true };
  },

  /** `{ email: true }` when the value is not an email address. */
  email: (control: AbstractControl): ValidationErrors | null => {
    const value = control.value();
    if (isEmpty(value)) return null;
    return typeof value === 'string' && value.length <= 254 && EMAIL.test(value)
      ? null
      : { email: true };
  },

  /** `{ min: { min, actual } }` when the number is below `min`. */
  min: (min: number): ValidatorFn => {
    return (control) => {
      const actual = toNumber(control.value());
      return actual !== null && actual < min ? { min: { min, actual } } : null;
    };
  },

  /** `{ max: { max, actual } }` when the number is above `max`. */
  max: (max: number): ValidatorFn => {
    return (control) => {
      const actual = toNumber(control.value());
      return actual !== null && actual > max ? { max: { max, actual } } : null;
    };
  },

  /** `{ minlength: { requiredLength, actualLength } }` for strings, arrays, sets and maps. */
  minLength: (requiredLength: number): ValidatorFn => {
    return (control) => {
      const value = control.value();
      const actualLength = isEmpty(value) ? null : lengthOf(value);
      return actualLength !== null && actualLength < requiredLength
        ? { minlength: { requiredLength, actualLength } }
        : null;
    };
  },

  /** `{ maxlength: { requiredLength, actualLength } }`. */
  maxLength: (requiredLength: number): ValidatorFn => {
    return (control) => {
      const actualLength = lengthOf(control.value());
      return actualLength !== null && actualLength > requiredLength
        ? { maxlength: { requiredLength, actualLength } }
        : null;
    };
  },

  /**
   * `{ pattern: { requiredPattern, actualValue } }`. A string pattern must
   * match the whole value (it is wrapped in `^(?:…)$`); a RegExp is used
   * as given.
   */
  pattern: (pattern: string | RegExp): ValidatorFn => {
    const regex = typeof pattern === 'string' ? new RegExp(`^(?:${pattern})$`) : pattern;
    const requiredPattern = typeof pattern === 'string' ? regex.source : String(pattern);
    return (control) => {
      const value = control.value();
      if (isEmpty(value)) return null;
      const actualValue = String(value);
      // A global or sticky RegExp keeps state between test() calls.
      regex.lastIndex = 0;
      return regex.test(actualValue) ? null : { pattern: { requiredPattern, actualValue } };
    };
  },

  /** Combines validators into one (errors merged). */
  compose: (validators: readonly (ValidatorFn | null | undefined)[]): ValidatorFn | null => {
    const list = validators.filter((v): v is ValidatorFn => typeof v === 'function');
    if (list.length === 0) return null;
    return (control) => mergeErrors(list.map((v) => v(control)));
  },

  /** Never fails. */
  nullValidator: (): ValidationErrors | null => {
    return null;
  },
} as const;

import type { AbstractControl, AsyncValidatorFn, ValidationErrors } from '@lipi-js/forms';

const TAKEN = new Set(['admin', 'root', 'lipi']);

/** Simulates a server check; aborted when the user keeps typing. */
export const usernameAvailable: AsyncValidatorFn = (control, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      resolve(TAKEN.has(String(control.value()).toLowerCase()) ? { taken: true } : null);
    }, 150);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason as Error);
    });
  });

/** Group validator: `password` and `confirm` must match. */
export function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const value = group.value() as { password?: string; confirm?: string };
  return value.password === value.confirm ? null : { mismatch: true };
}

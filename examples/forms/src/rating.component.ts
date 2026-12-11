import { Component, forwardRef, signal } from '@lipi-js/core';
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@lipi-js/forms';

/** A custom form control: 1–5 stars. */
@Component({
  selector: 'app-rating',
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => RatingComponent), multi: true },
  ],
  template: `
    @for (n of stars; track n) {
      <button
        type="button"
        [attr.aria-label]="n + ' stars'"
        [attr.aria-pressed]="n <= value()"
        [disabled]="disabled()"
        (click)="pick(n)"
      >
        {{ n <= value() ? '★' : '☆' }}
      </button>
    }
  `,
})
export class RatingComponent implements ControlValueAccessor {
  readonly stars = [1, 2, 3, 4, 5];
  readonly value = signal(0);
  readonly disabled = signal(false);
  private onChange: (value: unknown) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(value: unknown): void {
    this.value.set(typeof value === 'number' ? value : 0);
  }
  registerOnChange(fn: (value: unknown) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
  }
  pick(n: number): void {
    this.value.set(n);
    this.onChange(n);
    this.onTouched();
  }
}

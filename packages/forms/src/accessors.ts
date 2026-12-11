/**
 * Value accessors connect a form control to a DOM element (or a component).
 */
import {
  DestroyRef,
  Directive,
  effect,
  ElementRef,
  forwardRef,
  inject,
  InjectionToken,
  input,
  untracked,
  type Provider,
} from '@lipi-js/core';

/**
 * Connects a control to a view. Implement it on a component (and provide it
 * as NG_VALUE_ACCESSOR) to use `[(ngModel)]`, `[formControl]` or
 * `formControlName` with that component.
 */
export interface ControlValueAccessor {
  /** Model → view. */
  writeValue(value: unknown): void;
  /** Call `fn` with the new value when the view changes. */
  registerOnChange(fn: (value: unknown) => void): void;
  /** Call `fn` when the view is "touched" (usually on blur). */
  registerOnTouched(fn: () => void): void;
  setDisabledState?(disabled: boolean): void;
}

/**
 * Multi token for an element's value accessor:
 *
 * ```ts
 * providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => RatingInput), multi: true }]
 * ```
 */
export const NG_VALUE_ACCESSOR = new InjectionToken<readonly ControlValueAccessor[]>(
  'NG_VALUE_ACCESSOR',
);

/** `{ provide: NG_VALUE_ACCESSOR, useExisting: type, multi: true }`. */
export function provideValueAccessor(type: new () => ControlValueAccessor): Provider {
  return { provide: NG_VALUE_ACCESSOR, useExisting: type, multi: true };
}

const noop = (): void => undefined;

/** A model value as an input's text: '' for null/undefined, JSON never. */
function viewString(value: unknown): string {
  switch (typeof value) {
    case 'string':
      return value;
    case 'number':
    case 'bigint':
    case 'boolean':
      return String(value);
    default:
      return '';
  }
}

/** Shared plumbing: element, callbacks and listener cleanup. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- subclasses pick the element type
abstract class BaseAccessor<E extends Element> implements ControlValueAccessor {
  protected readonly element = inject<ElementRef<E>>(ElementRef).nativeElement;
  protected onChange: (value: unknown) => void = noop;
  protected onTouched: () => void = noop;
  private readonly destroyRef = inject(DestroyRef);

  abstract writeValue(value: unknown): void;

  registerOnChange(fn: (value: unknown) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    (this.element as unknown as { disabled: boolean }).disabled = disabled;
  }

  protected listen(type: string, handler: (event: Event) => void): void {
    const el = this.element;
    el.addEventListener(type, handler);
    this.destroyRef.onDestroy(() => {
      el.removeEventListener(type, handler);
    });
  }
}

function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
}

/**
 * Text inputs and textareas (also any element with `ngDefaultControl`).
 * While an input method editor is composing text (e.g. Devanagari or CJK
 * input), changes are reported once the composition ends.
 */
@Directive({
  selector:
    'input:not([type=checkbox])[formControlName],textarea[formControlName],input:not([type=checkbox])[formControl],textarea[formControl],input:not([type=checkbox])[ngModel],textarea[ngModel],[ngDefaultControl]',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => DefaultValueAccessor),
      multi: true,
    },
  ],
})
export class DefaultValueAccessor extends BaseAccessor<HTMLInputElement> {
  private composing = false;
  private readonly buffer = !isAndroid();

  constructor() {
    super();
    this.listen('input', () => {
      if (!this.buffer || !this.composing) this.onChange(this.element.value);
    });
    this.listen('blur', () => {
      this.onTouched();
    });
    this.listen('compositionstart', () => {
      this.composing = true;
    });
    this.listen('compositionend', () => {
      this.composing = false;
      if (this.buffer) this.onChange(this.element.value);
    });
  }

  writeValue(value: unknown): void {
    this.element.value = viewString(value);
  }
}

/** `<input type="number">`: numbers, or null when empty. */
@Directive({
  selector:
    'input[type=number][formControlName],input[type=number][formControl],input[type=number][ngModel]',
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => NumberValueAccessor), multi: true },
  ],
})
export class NumberValueAccessor extends BaseAccessor<HTMLInputElement> {
  constructor() {
    super();
    this.listen('input', () => {
      this.onChange(this.element.value === '' ? null : parseFloat(this.element.value));
    });
    this.listen('blur', () => {
      this.onTouched();
    });
  }

  writeValue(value: unknown): void {
    this.element.value = viewString(value);
  }
}

/** `<input type="range">`: numbers. */
@Directive({
  selector:
    'input[type=range][formControlName],input[type=range][formControl],input[type=range][ngModel]',
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => RangeValueAccessor), multi: true },
  ],
})
export class RangeValueAccessor extends BaseAccessor<HTMLInputElement> {
  constructor() {
    super();
    const report = (): void => {
      this.onChange(this.element.value === '' ? null : parseFloat(this.element.value));
    };
    this.listen('input', report);
    this.listen('change', report);
    this.listen('blur', () => {
      this.onTouched();
    });
  }

  writeValue(value: unknown): void {
    this.element.value = viewString(value);
  }
}

/** `<input type="checkbox">`: booleans. */
@Directive({
  selector:
    'input[type=checkbox][formControlName],input[type=checkbox][formControl],input[type=checkbox][ngModel]',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => CheckboxControlValueAccessor),
      multi: true,
    },
  ],
})
export class CheckboxControlValueAccessor extends BaseAccessor<HTMLInputElement> {
  constructor() {
    super();
    this.listen('change', () => {
      this.onChange(this.element.checked);
    });
    this.listen('blur', () => {
      this.onTouched();
    });
  }

  writeValue(value: unknown): void {
    this.element.checked = value === true;
  }
}

/**
 * `<input type="radio" [value]="v">`: the control's value is the `value` of
 * the checked radio (any type, compared with `Object.is`).
 */
@Directive({
  selector:
    'input[type=radio][formControlName],input[type=radio][formControl],input[type=radio][ngModel]',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => RadioControlValueAccessor),
      multi: true,
    },
  ],
})
export class RadioControlValueAccessor extends BaseAccessor<HTMLInputElement> {
  readonly value = input<unknown>();
  private modelValue: unknown = undefined;

  constructor() {
    super();
    this.listen('change', () => {
      if (this.element.checked) this.onChange(untracked(this.value));
    });
    this.listen('blur', () => {
      this.onTouched();
    });
    // A changed [value] re-evaluates whether this radio is the checked one.
    effect(() => {
      const own = this.value();
      untracked(() => {
        this.element.checked = Object.is(own, this.modelValue);
        if (typeof own === 'string' || typeof own === 'number') this.element.value = String(own);
      });
    });
  }

  writeValue(value: unknown): void {
    this.modelValue = value;
    this.element.checked = Object.is(value, untracked(this.value));
  }
}

/** A `<select>` accessor that NgSelectOption reports to. */
interface OptionHost {
  addOption(option: NgSelectOption): void;
  removeOption(option: NgSelectOption): void;
}

let nextOptionId = 0;

/**
 * `<select>` (single): the control's value is the selected option's
 * `[ngValue]` (any type) or `value` (string).
 */
@Directive({
  selector:
    'select:not([multiple])[formControlName],select:not([multiple])[formControl],select:not([multiple])[ngModel]',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => SelectControlValueAccessor),
      multi: true,
    },
  ],
})
export class SelectControlValueAccessor
  extends BaseAccessor<HTMLSelectElement>
  implements OptionHost
{
  private readonly options = new Set<NgSelectOption>();
  private modelValue: unknown = undefined;

  constructor() {
    super();
    this.listen('change', () => {
      const selected = this.element.selectedOptions[0];
      const option = [...this.options].find((o) => o.element === selected);
      this.onChange(option !== undefined ? option.optionValue() : this.element.value);
    });
    this.listen('blur', () => {
      this.onTouched();
    });
  }

  writeValue(value: unknown): void {
    this.modelValue = value;
    const option = [...this.options].find((o) => Object.is(o.optionValue(), value));
    if (option !== undefined) option.element.selected = true;
    else if (typeof value === 'string') this.element.value = value;
    else this.element.selectedIndex = -1;
  }

  /** @internal Options render after the select, so the value is applied again. */
  addOption(option: NgSelectOption): void {
    this.options.add(option);
    this.writeValue(this.modelValue);
  }

  /** @internal */
  removeOption(option: NgSelectOption): void {
    this.options.delete(option);
  }
}

/** `<select multiple>`: the control's value is an array of the selected options' values. */
@Directive({
  selector:
    'select[multiple][formControlName],select[multiple][formControl],select[multiple][ngModel]',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => SelectMultipleControlValueAccessor),
      multi: true,
    },
  ],
})
export class SelectMultipleControlValueAccessor
  extends BaseAccessor<HTMLSelectElement>
  implements OptionHost
{
  private readonly options = new Set<NgSelectOption>();
  private modelValue: readonly unknown[] = [];

  constructor() {
    super();
    this.listen('change', () => {
      const values = [...this.options]
        .filter((o) => o.element.selected)
        .sort((a, b) => a.element.index - b.element.index)
        .map((o) => o.optionValue());
      this.onChange(values);
    });
    this.listen('blur', () => {
      this.onTouched();
    });
  }

  writeValue(value: unknown): void {
    this.modelValue = Array.isArray(value) ? (value as readonly unknown[]) : [];
    for (const o of this.options)
      o.element.selected = this.modelValue.some((v) => Object.is(v, o.optionValue()));
  }

  /** @internal */
  addOption(option: NgSelectOption): void {
    this.options.add(option);
    this.writeValue(this.modelValue);
  }

  /** @internal */
  removeOption(option: NgSelectOption): void {
    this.options.delete(option);
  }
}

/**
 * `<option [ngValue]="object">` or `<option value="text">` inside a select
 * that has a form control. `ngValue` can be any value.
 */
@Directive({ selector: 'option' })
export class NgSelectOption {
  readonly ngValue = input<unknown>(undefined);
  readonly value = input<string | undefined>(undefined);
  /** @internal */
  readonly element = inject<ElementRef<HTMLOptionElement>>(ElementRef).nativeElement;
  private readonly id = `lipi-option-${String(++nextOptionId)}`;

  constructor() {
    const host: OptionHost | null =
      inject(SelectControlValueAccessor, { optional: true }) ??
      inject(SelectMultipleControlValueAccessor, { optional: true });
    effect(() => {
      const ngValue = this.ngValue();
      const value = this.value();
      untracked(() => {
        this.element.value = ngValue !== undefined ? this.id : (value ?? this.element.text);
        host?.addOption(this);
      });
    });
    inject(DestroyRef).onDestroy(() => {
      host?.removeOption(this);
    });
  }

  /** @internal The value this option stands for. */
  optionValue(): unknown {
    const ngValue = untracked(this.ngValue);
    return ngValue !== undefined ? ngValue : this.element.value;
  }
}

/** Built-in accessors preferred over DefaultValueAccessor when both match. */
const BUILT_IN_ACCESSORS: readonly (abstract new (...args: never[]) => unknown)[] = [
  NumberValueAccessor,
  RangeValueAccessor,
  CheckboxControlValueAccessor,
  RadioControlValueAccessor,
  SelectControlValueAccessor,
  SelectMultipleControlValueAccessor,
];

/**
 * Picks the accessor like Angular: a custom one first, then a built-in one,
 * then DefaultValueAccessor. Throws LIPI-F010 on ambiguity.
 */
export function selectValueAccessor(
  accessors: readonly ControlValueAccessor[],
  where: string,
): ControlValueAccessor | null {
  let fallback: ControlValueAccessor | null = null;
  let builtIn: ControlValueAccessor | null = null;
  let custom: ControlValueAccessor | null = null;
  for (const a of accessors) {
    if (a instanceof DefaultValueAccessor) fallback = a;
    else if (BUILT_IN_ACCESSORS.some((t) => a instanceof t)) {
      if (builtIn !== null)
        throw new Error(`LIPI-F010: More than one built-in value accessor matches ${where}.`);
      builtIn = a;
    } else {
      if (custom !== null)
        throw new Error(`LIPI-F010: More than one custom value accessor matches ${where}.`);
      custom = a;
    }
  }
  return custom ?? builtIn ?? fallback;
}

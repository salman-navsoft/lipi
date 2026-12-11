/**
 * The form model: FormControl, FormGroup and FormArray. State is held in
 * signals; `value`, `status`, `errors`, `touched`, `dirty` and the derived
 * flags are signals, so templates and `computed()` track them directly.
 */
import {
  batch,
  computed,
  signal,
  untracked,
  type Signal,
  type WritableSignal,
} from '@lipi-js/core';

/**
 * A control's validation status.
 * `'DISABLED'` takes precedence over `'INVALID'`, which takes precedence over `'PENDING'`.
 */
export type FormControlStatus = 'VALID' | 'INVALID' | 'PENDING' | 'DISABLED';
/** Validation errors keyed by error name, e.g. `{ required: true }`. */
export type ValidationErrors = Readonly<Record<string, unknown>>;
/** Returns errors, or null when valid. Reading signals inside is tracked. */
export type ValidatorFn = (control: AbstractControl) => ValidationErrors | null;
/** Async validation; `signal` aborts when a newer run starts or the control changes. */
export type AsyncValidatorFn = (
  control: AbstractControl,
  signal: AbortSignal,
) => Promise<ValidationErrors | null>;
/** When the view updates the model: on every change (default), on blur, or on submit. */
export type UpdateOn = 'change' | 'blur' | 'submit';

/** Validators and `updateOn` setting for a control, group or array. */
export interface AbstractControlOptions {
  readonly validators?: ValidatorFn | readonly ValidatorFn[] | null | undefined;
  readonly asyncValidators?: AsyncValidatorFn | readonly AsyncValidatorFn[] | null | undefined;
  readonly updateOn?: UpdateOn | undefined;
}

/** Options for value updates. */
export interface UpdateOptions {
  /** Don't notify the parent (its async validators don't re-run). */
  readonly onlySelf?: boolean;
}

function toArray<T>(value: T | readonly T[] | null | undefined): readonly T[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? (value as readonly T[]) : [value as T];
}

/** Merges validator results; null when every result is null. */
export function mergeErrors(
  results: readonly (ValidationErrors | null)[],
): ValidationErrors | null {
  let merged: Record<string, unknown> | null = null;
  for (const r of results) if (r !== null) merged = { ...(merged ?? {}), ...r };
  return merged;
}

type ValidatorsArg<T> = T | readonly T[] | AbstractControlOptions | null | undefined;

function readOptions(
  validatorsOrOptions: ValidatorsArg<ValidatorFn>,
  asyncValidators: AsyncValidatorFn | readonly AsyncValidatorFn[] | null | undefined,
): AbstractControlOptions {
  if (
    validatorsOrOptions !== null &&
    validatorsOrOptions !== undefined &&
    typeof validatorsOrOptions === 'object' &&
    !Array.isArray(validatorsOrOptions)
  ) {
    return validatorsOrOptions as AbstractControlOptions;
  }
  return {
    validators: validatorsOrOptions as ValidatorFn | readonly ValidatorFn[] | null | undefined,
    asyncValidators,
  };
}

/** Base class of `FormControl`, `FormGroup` and `FormArray`, with state held in signals. */
export abstract class AbstractControl<TValue = unknown, TRawValue = TValue> {
  /** The current value. Groups and arrays leave out disabled children. */
  abstract readonly value: Signal<TValue>;

  private parentControl: FormGroup | FormArray | null = null;
  private readonly validatorList: WritableSignal<readonly ValidatorFn[]>;
  private readonly asyncValidatorList: WritableSignal<readonly AsyncValidatorFn[]>;
  private readonly asyncErrors = signal<ValidationErrors | null>(null);
  private readonly asyncRunning = signal(false);
  private asyncController: AbortController | null = null;
  private updateOnOption: UpdateOn | undefined;
  /** Own flags; groups and arrays combine them with their children's. */
  protected readonly ownDisabled = signal(false);
  protected readonly ownTouched = signal(false);
  protected readonly ownDirty = signal(false);

  constructor(options: AbstractControlOptions) {
    this.validatorList = signal(toArray(options.validators));
    this.asyncValidatorList = signal(toArray(options.asyncValidators));
    this.updateOnOption = options.updateOn;
  }

  /** @internal Child controls (empty for FormControl); tracked. */
  abstract childControls(): readonly AbstractControl[];

  /** True when disabled (a group or array: when every child is disabled). */
  readonly disabled: Signal<boolean> = computed(() => {
    const children = this.childControls();
    return children.length === 0 ? this.ownDisabled() : children.every((c) => c.disabled());
  });
  readonly enabled: Signal<boolean> = computed(() => !this.disabled());

  /** Errors from this control's synchronous validators. */
  private readonly syncErrors = computed(() =>
    this.disabled() ? null : mergeErrors(this.validatorList().map((v) => v(this))),
  );

  /** This control's own errors (sync, or async when sync passed), or null. */
  readonly errors: Signal<ValidationErrors | null> = computed(() => {
    if (this.disabled()) return null;
    return this.syncErrors() ?? this.asyncErrors();
  });

  readonly status: Signal<FormControlStatus> = computed(() => {
    if (this.disabled()) return 'DISABLED';
    if (this.errors() !== null) return 'INVALID';
    const children = this.childControls();
    if (children.some((c) => c.status() === 'INVALID')) return 'INVALID';
    if (this.asyncRunning() || children.some((c) => c.status() === 'PENDING')) return 'PENDING';
    return 'VALID';
  });
  readonly valid: Signal<boolean> = computed(() => this.status() === 'VALID');
  readonly invalid: Signal<boolean> = computed(() => this.status() === 'INVALID');
  readonly pending: Signal<boolean> = computed(() => this.status() === 'PENDING');

  /** True once the user left the control (blur), or a descendant was touched. */
  readonly touched: Signal<boolean> = computed(
    () => this.ownTouched() || this.childControls().some((c) => c.touched()),
  );
  readonly untouched: Signal<boolean> = computed(() => !this.touched());
  /** True once the user changed the value in the view, or a descendant's. */
  readonly dirty: Signal<boolean> = computed(
    () => this.ownDirty() || this.childControls().some((c) => c.dirty()),
  );
  readonly pristine: Signal<boolean> = computed(() => !this.dirty());

  get parent(): FormGroup | FormArray | null {
    return this.parentControl;
  }

  /** @internal */
  setParent(parent: FormGroup | FormArray | null): void {
    this.parentControl = parent;
  }

  /** The top-level control (this control when it has no parent). */
  get root(): AbstractControl {
    return this.parentControl === null ? this : this.parentControl.root;
  }

  /** @internal Used by NgForm and NgModel, whose options arrive after construction. */
  setUpdateOn(updateOn: UpdateOn | undefined): void {
    this.updateOnOption = updateOn;
  }

  /** `updateOn` of this control, else its parent's, else `'change'`. */
  get updateOn(): UpdateOn {
    return this.updateOnOption ?? this.parentControl?.updateOn ?? 'change';
  }

  abstract setValue(value: TRawValue, options?: UpdateOptions): void;
  abstract patchValue(value: unknown, options?: UpdateOptions): void;
  abstract reset(value?: unknown, options?: UpdateOptions): void;
  /** The value including disabled children. */
  abstract getRawValue(): TRawValue;

  // -- touched / dirty -------------------------------------------------------

  markAsTouched(): void {
    this.ownTouched.set(true);
  }

  /**
   * Clears touched on this control and its descendants. Ancestors stay
   * touched only through their other descendants (as in Angular).
   */
  markAsUntouched(): void {
    batch(() => {
      this.ownTouched.set(false);
      for (const c of untracked(() => this.childControls())) c.markAsUntouched();
      for (let p: AbstractControl | null = this.parentControl; p !== null; p = p.parentControl)
        p.ownTouched.set(false);
    });
  }

  markAllAsTouched(): void {
    batch(() => {
      this.ownTouched.set(true);
      for (const c of untracked(() => this.childControls())) c.markAllAsTouched();
    });
  }

  markAsDirty(): void {
    this.ownDirty.set(true);
  }

  /**
   * Clears dirty on this control and its descendants. Ancestors stay dirty
   * only through their other descendants (as in Angular).
   */
  markAsPristine(): void {
    batch(() => {
      this.ownDirty.set(false);
      for (const c of untracked(() => this.childControls())) c.markAsPristine();
      for (let p: AbstractControl | null = this.parentControl; p !== null; p = p.parentControl)
        p.ownDirty.set(false);
    });
  }

  // -- enable / disable ------------------------------------------------------

  /** Disables this control and its descendants: no validation, left out of parent values. */
  disable(options: UpdateOptions = {}): void {
    batch(() => {
      this.ownDisabled.set(true);
      for (const c of untracked(() => this.childControls())) c.disable({ onlySelf: true });
    });
    this.validityChanged(options);
  }

  enable(options: UpdateOptions = {}): void {
    batch(() => {
      this.ownDisabled.set(false);
      for (const c of untracked(() => this.childControls())) c.enable({ onlySelf: true });
    });
    this.validityChanged(options);
  }

  // -- validators ------------------------------------------------------------

  setValidators(validators: ValidatorFn | readonly ValidatorFn[] | null): void {
    this.validatorList.set(toArray(validators));
    this.runAsyncValidators();
  }

  addValidators(validators: ValidatorFn | readonly ValidatorFn[]): void {
    const current = untracked(this.validatorList);
    this.setValidators([...current, ...toArray(validators).filter((v) => !current.includes(v))]);
  }

  removeValidators(validators: ValidatorFn | readonly ValidatorFn[]): void {
    const remove = toArray(validators);
    this.setValidators(untracked(this.validatorList).filter((v) => !remove.includes(v)));
  }

  clearValidators(): void {
    this.setValidators(null);
  }

  hasValidator(validator: ValidatorFn): boolean {
    return untracked(this.validatorList).includes(validator);
  }

  setAsyncValidators(validators: AsyncValidatorFn | readonly AsyncValidatorFn[] | null): void {
    this.asyncValidatorList.set(toArray(validators));
    this.runAsyncValidators();
  }

  addAsyncValidators(validators: AsyncValidatorFn | readonly AsyncValidatorFn[]): void {
    const current = untracked(this.asyncValidatorList);
    this.setAsyncValidators([
      ...current,
      ...toArray(validators).filter((v) => !current.includes(v)),
    ]);
  }

  removeAsyncValidators(validators: AsyncValidatorFn | readonly AsyncValidatorFn[]): void {
    const remove = toArray(validators);
    this.setAsyncValidators(untracked(this.asyncValidatorList).filter((v) => !remove.includes(v)));
  }

  clearAsyncValidators(): void {
    this.setAsyncValidators(null);
  }

  /** Re-runs async validators (sync validators are always current) and notifies the parent. */
  updateValueAndValidity(options: UpdateOptions = {}): void {
    this.validityChanged(options);
  }

  // -- errors and lookup -----------------------------------------------------

  /** The control at `path` (`'address.street'`, `['items', 0]`), or null. */
  get(path: string | readonly (string | number)[]): AbstractControl | null {
    const parts = typeof path === 'string' ? (path === '' ? [] : path.split('.')) : path;
    const [first, ...rest] = parts;
    if (first === undefined) return null;
    let current = this.child(first);
    for (const part of rest) {
      if (current === null) return null;
      current = current.child(part);
    }
    return current;
  }

  /** @internal A direct child by name or index. */
  child(_key: string | number): AbstractControl | null {
    return null;
  }

  getError(code: string, path?: string | readonly (string | number)[]): unknown {
    const control = path === undefined ? (this as AbstractControl) : this.get(path);
    return control?.errors()?.[code] ?? null;
  }

  hasError(code: string, path?: string | readonly (string | number)[]): boolean {
    const control = path === undefined ? (this as AbstractControl) : this.get(path);
    const errors = control?.errors() ?? null;
    return errors !== null && Object.prototype.hasOwnProperty.call(errors, code);
  }

  // -- internals -------------------------------------------------------------

  /** After a value or state change: re-run async validators here and up the tree. */
  protected validityChanged(options: UpdateOptions = {}): void {
    this.runAsyncValidators();
    if (options.onlySelf !== true)
      (this.parentControl as AbstractControl | null)?.validityChanged();
  }

  private runAsyncValidators(): void {
    this.asyncController?.abort();
    this.asyncController = null;
    const validators = untracked(this.asyncValidatorList);
    if (
      validators.length === 0 ||
      untracked(this.disabled) ||
      untracked(this.syncErrors) !== null ||
      // As in Angular: a group's async validators wait until its children are valid.
      untracked(() => this.childControls().some((c) => c.status() === 'INVALID'))
    ) {
      batch(() => {
        this.asyncErrors.set(null);
        this.asyncRunning.set(false);
      });
      return;
    }
    const controller = new AbortController();
    this.asyncController = controller;
    batch(() => {
      this.asyncErrors.set(null);
      this.asyncRunning.set(true);
    });
    const finish = (errors: ValidationErrors | null): void => {
      if (controller.signal.aborted) return;
      this.asyncController = null;
      batch(() => {
        this.asyncErrors.set(errors);
        this.asyncRunning.set(false);
      });
    };
    let runs: Promise<ValidationErrors | null>[];
    try {
      runs = validators.map((v) => v(this as AbstractControl, controller.signal));
    } catch (error) {
      finish({ asyncValidator: error });
      return;
    }
    Promise.all(runs).then(
      (results) => {
        finish(mergeErrors(results));
      },
      (error: unknown) => {
        // A failing validator makes the control invalid rather than stuck in PENDING.
        finish({ asyncValidator: error });
      },
    );
  }
}

/**
 * A single value. `reset()` returns to the initial value (as Angular's
 * `nonNullable: true`), or to the value passed to it.
 */
export class FormControl<T = unknown> extends AbstractControl<T> {
  private readonly current: WritableSignal<T>;
  readonly value: Signal<T>;
  /** The value `reset()` returns to. */
  readonly defaultValue: T;

  constructor(
    value: T,
    validatorsOrOptions?: ValidatorsArg<ValidatorFn>,
    asyncValidators?: AsyncValidatorFn | readonly AsyncValidatorFn[] | null,
  ) {
    super(readOptions(validatorsOrOptions, asyncValidators));
    this.defaultValue = value;
    this.current = signal(value);
    this.value = this.current.asReadonly();
    this.validityChanged({ onlySelf: true });
  }

  childControls(): readonly AbstractControl[] {
    return [];
  }

  setValue(value: T, options: UpdateOptions = {}): void {
    this.current.set(value);
    this.validityChanged(options);
  }

  patchValue(value: T, options: UpdateOptions = {}): void {
    this.setValue(value, options);
  }

  /** Back to `value` (default: the initial value), pristine and untouched. */
  reset(value: T = this.defaultValue, options: UpdateOptions = {}): void {
    batch(() => {
      this.current.set(value);
      this.markAsPristine();
      this.markAsUntouched();
    });
    this.validityChanged(options);
  }

  getRawValue(): T {
    return untracked(this.value);
  }
}

/** The value type of a control. */
export type ValueOf<C> = C extends AbstractControl<infer V> ? V : never;
/** The raw value type of a control (disabled children included). */
export type RawValueOf<C> = C extends AbstractControl<unknown, infer R> ? R : never;

type GroupValue<C extends Record<string, AbstractControl>> = { [K in keyof C]: ValueOf<C[K]> };
type GroupRawValue<C extends Record<string, AbstractControl>> = {
  [K in keyof C]: RawValueOf<C[K]>;
};

function adopt(control: AbstractControl, parent: FormGroup | FormArray): void {
  if (control.parent !== null && control.parent !== parent) {
    throw new Error(
      'LIPI-F001: A control can only belong to one FormGroup or FormArray. Create a new control, or remove it from its current parent first.',
    );
  }
  control.setParent(parent);
}

/**
 * Named child controls. Its value leaves out disabled children, so it is
 * typed as `Partial`; `getRawValue()` includes them.
 */
export class FormGroup<
  C extends Record<string, AbstractControl> = Record<string, AbstractControl>,
> extends AbstractControl<Partial<GroupValue<C>>, GroupRawValue<C>> {
  private readonly controlMap: WritableSignal<C>;
  readonly value: Signal<Partial<GroupValue<C>>>;

  constructor(
    controls: C,
    validatorsOrOptions?: ValidatorsArg<ValidatorFn>,
    asyncValidators?: AsyncValidatorFn | readonly AsyncValidatorFn[] | null,
  ) {
    super(readOptions(validatorsOrOptions, asyncValidators));
    for (const c of Object.values(controls)) adopt(c, this);
    this.controlMap = signal({ ...controls });
    this.value = computed(() => {
      const entries = Object.entries(this.controlMap());
      const allDisabled = entries.length > 0 && entries.every(([, c]) => c.disabled());
      const out: Record<string, unknown> = {};
      for (const [k, c] of entries) if (allDisabled || !c.disabled()) out[k] = c.value();
      return out as Partial<GroupValue<C>>;
    });
    this.validityChanged({ onlySelf: true });
  }

  /** The child controls by name (tracked). */
  get controls(): C {
    return this.controlMap();
  }

  childControls(): readonly AbstractControl[] {
    return Object.values(this.controlMap());
  }

  override child(key: string | number): AbstractControl | null {
    return untracked(this.controlMap)[key] ?? null;
  }

  /** Adds a control unless one with that name exists. */
  addControl(name: string, control: AbstractControl): void {
    if (untracked(this.controlMap)[name] !== undefined) return;
    this.setControl(name, control);
  }

  /** Adds or replaces a control. */
  setControl(name: string, control: AbstractControl): void {
    adopt(control, this);
    const previous = untracked(this.controlMap)[name];
    if (previous !== undefined && previous !== control) previous.setParent(null);
    this.controlMap.update((m) => ({ ...m, [name]: control }));
    this.validityChanged();
  }

  removeControl(name: string): void {
    const map = untracked(this.controlMap);
    const control = map[name];
    if (control === undefined) return;
    control.setParent(null);
    this.controlMap.set(
      Object.fromEntries(Object.entries(map).filter(([key]) => key !== name)) as C,
    );
    this.validityChanged();
  }

  /** Whether an enabled control with this name exists. */
  contains(name: string): boolean {
    const control = untracked(this.controlMap)[name];
    return control !== undefined && !untracked(control.disabled);
  }

  /** Sets every child; throws LIPI-F002 if a key is missing or unknown. */
  setValue(value: GroupRawValue<C>, options: UpdateOptions = {}): void {
    const map = untracked(this.controlMap);
    const given = value as Record<string, unknown>;
    for (const key of Object.keys(map)) {
      if (!(key in given)) throw new Error(`LIPI-F002: setValue is missing a value for '${key}'.`);
    }
    for (const key of Object.keys(given)) {
      if (map[key] === undefined) throw new Error(`LIPI-F002: There is no control named '${key}'.`);
    }
    batch(() => {
      for (const [key, control] of Object.entries(map))
        control.setValue(given[key], { onlySelf: true });
    });
    this.validityChanged(options);
  }

  /** Sets the children present in `value`; others keep their value. */
  patchValue(
    value: Partial<GroupRawValue<C>> | Readonly<Record<string, unknown>>,
    options: UpdateOptions = {},
  ): void {
    const map = untracked(this.controlMap);
    batch(() => {
      for (const [key, v] of Object.entries(value)) map[key]?.patchValue(v, { onlySelf: true });
    });
    this.validityChanged(options);
  }

  reset(
    value: Partial<GroupRawValue<C>> | Readonly<Record<string, unknown>> = {},
    options: UpdateOptions = {},
  ): void {
    const given = value as Record<string, unknown>;
    batch(() => {
      for (const [key, control] of Object.entries(untracked(this.controlMap))) {
        if (key in given) control.reset(given[key], { onlySelf: true });
        else control.reset(undefined, { onlySelf: true });
      }
      this.ownDirty.set(false);
      this.ownTouched.set(false);
    });
    this.validityChanged(options);
  }

  getRawValue(): GroupRawValue<C> {
    const out: Record<string, unknown> = {};
    for (const [k, c] of Object.entries(untracked(this.controlMap))) out[k] = c.getRawValue();
    return out as GroupRawValue<C>;
  }
}

/** An ordered list of controls. Its value leaves out disabled children. */
export class FormArray<C extends AbstractControl = AbstractControl> extends AbstractControl<
  ValueOf<C>[],
  RawValueOf<C>[]
> {
  private readonly list: WritableSignal<readonly C[]>;
  readonly value: Signal<ValueOf<C>[]>;
  /** Number of controls (tracked). */
  readonly length: Signal<number>;

  constructor(
    controls: readonly C[],
    validatorsOrOptions?: ValidatorsArg<ValidatorFn>,
    asyncValidators?: AsyncValidatorFn | readonly AsyncValidatorFn[] | null,
  ) {
    super(readOptions(validatorsOrOptions, asyncValidators));
    for (const c of controls) adopt(c, this);
    this.list = signal([...controls]);
    this.length = computed(() => this.list().length);
    this.value = computed(() => {
      const list = this.list();
      const allDisabled = list.length > 0 && list.every((c) => c.disabled());
      return list.filter((c) => allDisabled || !c.disabled()).map((c) => c.value() as ValueOf<C>);
    });
    this.validityChanged({ onlySelf: true });
  }

  /** The controls (tracked). */
  get controls(): readonly C[] {
    return this.list();
  }

  childControls(): readonly AbstractControl[] {
    return this.list();
  }

  override child(key: string | number): AbstractControl | null {
    const index = typeof key === 'number' ? key : Number(key);
    return Number.isInteger(index) ? (untracked(this.list)[index] ?? null) : null;
  }

  /** The control at `index` (negative counts from the end). */
  at(index: number): C {
    const list = untracked(this.list);
    const control = list[index < 0 ? list.length + index : index];
    if (control === undefined) {
      throw new Error(
        `LIPI-F003: No control at index ${index} (the FormArray has ${list.length}).`,
      );
    }
    return control;
  }

  push(control: C): void {
    this.insert(untracked(this.list).length, control);
  }

  insert(index: number, control: C): void {
    adopt(control, this);
    this.list.update((l) => [...l.slice(0, index), control, ...l.slice(index)]);
    this.validityChanged();
  }

  removeAt(index: number): void {
    const list = untracked(this.list);
    const i = index < 0 ? list.length + index : index;
    const control = list[i];
    if (control === undefined) return;
    control.setParent(null);
    this.list.set(list.filter((_, j) => j !== i));
    this.validityChanged();
  }

  setControl(index: number, control: C): void {
    adopt(control, this);
    const list = untracked(this.list);
    list[index]?.setParent(null);
    this.list.set(list.map((c, i) => (i === index ? control : c)));
    this.validityChanged();
  }

  clear(): void {
    for (const c of untracked(this.list)) c.setParent(null);
    this.list.set([]);
    this.validityChanged();
  }

  /** Sets every control; throws LIPI-F002 if the lengths differ. */
  setValue(value: RawValueOf<C>[], options: UpdateOptions = {}): void {
    const list = untracked(this.list);
    if (value.length !== list.length) {
      throw new Error(
        `LIPI-F002: setValue got ${value.length} values for a FormArray of ${list.length} controls.`,
      );
    }
    batch(() => {
      list.forEach((c, i) => {
        c.setValue(value[i], { onlySelf: true });
      });
    });
    this.validityChanged(options);
  }

  /** Sets the first `value.length` controls; extra values are ignored. */
  patchValue(value: readonly unknown[], options: UpdateOptions = {}): void {
    const list = untracked(this.list);
    batch(() => {
      value.forEach((v, i) => {
        list[i]?.patchValue(v, { onlySelf: true });
      });
    });
    this.validityChanged(options);
  }

  reset(value: readonly unknown[] = [], options: UpdateOptions = {}): void {
    batch(() => {
      untracked(this.list).forEach((c, i) => {
        c.reset(i < value.length ? value[i] : undefined, { onlySelf: true });
      });
      this.ownDirty.set(false);
      this.ownTouched.set(false);
    });
    this.validityChanged(options);
  }

  getRawValue(): RawValueOf<C>[] {
    return untracked(this.list).map((c) => c.getRawValue() as RawValueOf<C>);
  }
}

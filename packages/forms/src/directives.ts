/**
 * Form directives: reactive (`[formGroup]`, `formControlName`, …) and
 * template-driven (`ngForm`, `[(ngModel)]`, `ngModelGroup`).
 */
import {
  computed,
  DestroyRef,
  Directive,
  effect,
  ElementRef,
  forwardRef,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
  type AfterViewInit,
  type OnInit,
  type OutputEmitterRef,
  type Signal,
} from '@lipi-js/core';
import { HOST_COMPONENT } from '@lipi-js/core/internal';
import { NG_VALUE_ACCESSOR, selectValueAccessor, type ControlValueAccessor } from './accessors.js';
import {
  NG_ASYNC_VALIDATORS,
  NG_VALIDATORS,
  toAsyncValidatorFn,
  toValidatorFn,
} from './validator-directives.js';
import {
  FormArray,
  FormControl,
  FormGroup,
  type AbstractControl,
  type FormControlStatus,
  type UpdateOn,
  type ValidationErrors,
} from './model.js';

// ---------------------------------------------------------------------------
// Shared state API and status classes
// ---------------------------------------------------------------------------

/** Signals of a directive's control, for templates (`#name="ngModel"`, `name.invalid()`). */
abstract class ControlState {
  /** The control, or null before it is available. */
  abstract readonly control: Signal<AbstractControl | null>;

  readonly value: Signal<unknown> = computed(() => this.control()?.value() ?? null);
  readonly status: Signal<FormControlStatus | null> = computed(
    () => this.control()?.status() ?? null,
  );
  readonly errors: Signal<ValidationErrors | null> = computed(
    () => this.control()?.errors() ?? null,
  );
  readonly valid: Signal<boolean> = computed(() => this.control()?.valid() ?? false);
  readonly invalid: Signal<boolean> = computed(() => this.control()?.invalid() ?? false);
  readonly pending: Signal<boolean> = computed(() => this.control()?.pending() ?? false);
  readonly disabled: Signal<boolean> = computed(() => this.control()?.disabled() ?? false);
  readonly touched: Signal<boolean> = computed(() => this.control()?.touched() ?? false);
  readonly untouched: Signal<boolean> = computed(() => !this.touched());
  readonly dirty: Signal<boolean> = computed(() => this.control()?.dirty() ?? false);
  readonly pristine: Signal<boolean> = computed(() => !this.dirty());

  hasError(code: string, path?: string | readonly (string | number)[]): boolean {
    return this.control()?.hasError(code, path) ?? false;
  }

  getError(code: string, path?: string | readonly (string | number)[]): unknown {
    return this.control()?.getError(code, path) ?? null;
  }
}

/** Adds `ng-valid`, `ng-invalid`, `ng-pending`, `ng-touched`, `ng-untouched`, `ng-dirty`, `ng-pristine`. */
function statusClasses(state: ControlState, element: Element): void {
  effect(() => {
    const control = state.control();
    const classes: Record<string, boolean> =
      control === null
        ? {}
        : {
            'ng-valid': control.valid(),
            'ng-invalid': control.invalid(),
            'ng-pending': control.pending(),
            'ng-touched': control.touched(),
            'ng-untouched': control.untouched(),
            'ng-dirty': control.dirty(),
            'ng-pristine': control.pristine(),
          };
    untracked(() => {
      for (const name of STATUS_CLASSES) element.classList.toggle(name, classes[name] === true);
    });
  });
}

const STATUS_CLASSES = [
  'ng-valid',
  'ng-invalid',
  'ng-pending',
  'ng-touched',
  'ng-untouched',
  'ng-dirty',
  'ng-pristine',
] as const;

// ---------------------------------------------------------------------------
// Containers
// ---------------------------------------------------------------------------

/** A top-level form directive (`[formGroup]` or `ngForm`). */
export interface FormRoot {
  readonly submitted: Signal<boolean>;
  /** @internal */
  addControlDirective(directive: NgControl): void;
  /** @internal */
  removeControlDirective(directive: NgControl): void;
}

/** A directive holding a group or array; child directives find it by injection. */
export abstract class ControlContainer extends ControlState {
  abstract override readonly control: Signal<FormGroup | FormArray | null>;
  /** The top-level form directive, or null. */
  abstract readonly formDirective: FormRoot | null;
}

/** A directive bound to one FormControl and a value accessor. */
export abstract class NgControl extends ControlState implements OnInit, AfterViewInit {
  abstract override readonly control: Signal<FormControl | null>;
  /** Name in the parent container (null for standalone controls). */
  abstract readonly name: Signal<string | number | null>;

  private readonly injector = inject(Injector);
  private readonly accessor = signal<ControlValueAccessor | null>(null);
  /** Commits a value held back by `updateOn: 'blur' | 'submit'`. */
  private commitPending: () => void = () => undefined;
  protected readonly element = inject<ElementRef>(ElementRef).nativeElement;

  /**
   * Binds the control to the accessor. In ngOnInit rather than the
   * constructor: `control` is a subclass field, which doesn't exist yet
   * while this constructor runs.
   */
  ngOnInit(): void {
    const own = this.injector.get(NG_VALUE_ACCESSOR, { self: true, optional: true });
    if (own !== null) this.accessor.set(selectValueAccessor(own, this.describe()));
    statusClasses(this, this.element);
    this.attachValidators();
    effect((onCleanup) => {
      const control = this.control();
      const accessor = this.accessor();
      if (control === null || accessor === null) return;
      let active = true;
      onCleanup(() => {
        active = false;
        this.commitPending = () => undefined;
      });
      /** Last value that came from the view, so it isn't written back (keeps "1." while typing). */
      let fromView: { value: unknown } | null = null;
      let pending: { value: unknown } | null = null;
      const commit = (value: unknown): void => {
        pending = null;
        fromView = { value };
        control.setValue(value);
        this.viewToModelUpdate(value);
      };
      untracked(() => {
        accessor.registerOnChange((value) => {
          if (!active) return;
          control.markAsDirty();
          if (control.updateOn === 'change') commit(value);
          else pending = { value };
        });
        accessor.registerOnTouched(() => {
          if (!active) return;
          if (control.updateOn === 'blur' && pending !== null) commit(pending.value);
          control.markAsTouched();
        });
      });
      this.commitPending = () => {
        if (active && pending !== null) commit(pending.value);
      };
      effect(() => {
        const value = control.value();
        untracked(() => {
          const echo = fromView !== null && Object.is(fromView.value, value);
          fromView = null;
          if (!echo) accessor.writeValue(value);
        });
      });
      effect(() => {
        const disabled = control.disabled();
        untracked(() => accessor.setDisabledState?.(disabled));
      });
    });
  }

  /** Adds the element's validator directives (`required`, …) to the control while bound. */
  private attachValidators(): void {
    const validators = (this.injector.get(NG_VALIDATORS, { self: true, optional: true }) ?? []).map(
      toValidatorFn,
    );
    const asyncValidators = (
      this.injector.get(NG_ASYNC_VALIDATORS, { self: true, optional: true }) ?? []
    ).map(toAsyncValidatorFn);
    if (validators.length === 0 && asyncValidators.length === 0) return;
    effect((onCleanup) => {
      const control = this.control();
      if (control === null) return;
      untracked(() => {
        control.addValidators(validators);
        control.addAsyncValidators(asyncValidators);
      });
      onCleanup(() => {
        untracked(() => {
          control.removeValidators(validators);
          control.removeAsyncValidators(asyncValidators);
        });
      });
    });
  }

  /** Finds the accessor of the element's component (created after this directive). */
  ngAfterViewInit(): void {
    if (untracked(this.accessor) !== null) return;
    const host = this.injector.get(HOST_COMPONENT, { self: true, optional: true });
    const accessors = host?.injector.get(NG_VALUE_ACCESSOR, { self: true, optional: true });
    const accessor = accessors ? selectValueAccessor(accessors, this.describe()) : null;
    if (accessor === null) {
      throw new Error(
        `LIPI-F011: No value accessor for ${this.describe()}. Form controls work on input, textarea and select elements, and on components that provide NG_VALUE_ACCESSOR.`,
      );
    }
    this.accessor.set(accessor);
  }

  /** @internal Called by the form on submit, for `updateOn: 'submit'`. */
  flushPending(): void {
    this.commitPending();
  }

  /** @internal Called by the form after it reset its controls (`value`: the reset values given). */
  afterFormReset(_value: Readonly<Record<string, unknown>> | undefined): void {
    // NgModel reports the reset value to its model.
  }

  /** Hook: a value from the view was written to the control. */
  protected viewToModelUpdate(_value: unknown): void {
    // NgModel emits ngModelChange.
  }

  private describe(): string {
    const name = untracked(this.name);
    return `<${this.element.tagName.toLowerCase()}>${name === null ? '' : ` with name '${String(name)}'`}`;
  }
}

/**
 * The child `name` of `parent`, read tracked: a directive rebinds when the
 * group or array changes shape (`removeAt`, `setControl`, `addControl`).
 */
function controlAt(
  parent: FormGroup | FormArray | null,
  name: string | number | null,
): AbstractControl | null {
  if (parent === null || name === null) return null;
  if (parent instanceof FormArray) {
    const index = typeof name === 'number' ? name : Number(name);
    return Number.isInteger(index) ? (parent.controls[index] ?? null) : null;
  }
  return (parent.controls as Record<string, AbstractControl | undefined>)[String(name)] ?? null;
}

function onSubmitAndReset(
  element: Element,
  submit: (event: Event) => void,
  reset: () => void,
): void {
  const onSubmit = (event: Event): void => {
    // Dialog forms close the dialog; others must not reload the page.
    if ((event.target as HTMLFormElement | null)?.method !== 'dialog') event.preventDefault();
    submit(event);
  };
  const onReset = (event: Event): void => {
    // The model decides the reset values, not the HTML defaults.
    event.preventDefault();
    reset();
  };
  element.addEventListener('submit', onSubmit);
  element.addEventListener('reset', onReset);
  inject(DestroyRef).onDestroy(() => {
    element.removeEventListener('submit', onSubmit);
    element.removeEventListener('reset', onReset);
  });
}

/** Shared by `[formGroup]` and `ngForm`. */
abstract class FormRootBase extends ControlContainer implements FormRoot, OnInit {
  /**
   * Emits on submit, after pending `updateOn: 'submit'` values are committed.
   * Declared by each subclass: the compiler reads outputs from the class itself.
   */
  abstract readonly ngSubmit: OutputEmitterRef<Event>;
  private readonly submittedSignal = signal(false);
  readonly submitted: Signal<boolean> = this.submittedSignal.asReadonly();
  readonly formDirective: FormRoot = this;
  private readonly controlDirectives = new Set<NgControl>();
  private readonly hostElement: Element;

  constructor() {
    super();
    const element = inject<ElementRef>(ElementRef).nativeElement;
    // The form validates itself; the browser's validation would block `submit`.
    if (element.tagName === 'FORM' && !element.hasAttribute('ngNativeValidate'))
      element.setAttribute('novalidate', '');
    this.hostElement = element;
    onSubmitAndReset(
      element,
      (event) => {
        this.onSubmit(event);
      },
      () => {
        this.resetForm();
      },
    );
  }

  /** Status classes; in ngOnInit because `control` is a subclass field. */
  ngOnInit(): void {
    statusClasses(this, this.hostElement);
  }

  /** Commits pending values, marks the form submitted and emits `ngSubmit`. */
  onSubmit(event: Event): void {
    for (const d of this.controlDirectives) d.flushPending();
    this.submittedSignal.set(true);
    this.ngSubmit.emit(event);
  }

  /** Resets the model (to initial values, or `value`) and the submitted flag. */
  resetForm(value?: Readonly<Record<string, unknown>>): void {
    untracked(this.control)?.reset(value as never);
    for (const d of this.controlDirectives) d.afterFormReset(value);
    this.submittedSignal.set(false);
  }

  addControlDirective(directive: NgControl): void {
    this.controlDirectives.add(directive);
  }

  removeControlDirective(directive: NgControl): void {
    this.controlDirectives.delete(directive);
  }
}

/** Registers a control directive with its form, for `updateOn: 'submit'`. */
function registerWithForm(directive: NgControl, parent: ControlContainer | null): void {
  const form = parent?.formDirective ?? null;
  if (form === null) return;
  form.addControlDirective(directive);
  inject(DestroyRef).onDestroy(() => {
    form.removeControlDirective(directive);
  });
}

// ---------------------------------------------------------------------------
// Reactive forms
// ---------------------------------------------------------------------------

/** `<form [formGroup]="form" (ngSubmit)="save()">`. */
@Directive({
  selector: '[formGroup]',
  exportAs: 'ngForm',
  providers: [{ provide: ControlContainer, useExisting: forwardRef(() => FormGroupDirective) }],
})
export class FormGroupDirective extends FormRootBase {
  readonly formGroup = input.required<FormGroup>();
  readonly ngSubmit = output<Event>();
  readonly control: Signal<FormGroup> = computed(() => this.formGroup());
}

function requireParent(
  parent: ControlContainer | null,
  directive: string,
  name: string,
): ControlContainer {
  if (parent === null) {
    throw new Error(
      `LIPI-F012: ${directive} must be inside an element with [formGroup] (or formGroupName / formArrayName); found it on '${name}' without one.`,
    );
  }
  return parent;
}

/** `<div formGroupName="address">`: a nested FormGroup by name. */
@Directive({
  selector: '[formGroupName]',
  providers: [{ provide: ControlContainer, useExisting: forwardRef(() => FormGroupName) }],
})
export class FormGroupName extends ControlContainer {
  readonly formGroupName = input.required<string | number>();
  private readonly parent = inject(ControlContainer, { skipSelf: true, optional: true });
  readonly formDirective: FormRoot | null = this.parent?.formDirective ?? null;
  readonly control: Signal<FormGroup | null> = computed(() => {
    const parent = requireParent(this.parent, 'formGroupName', String(this.formGroupName()));
    const c = controlAt(parent.control(), this.formGroupName());
    return c instanceof FormGroup ? c : null;
  });

  private readonly hostElement = inject<ElementRef>(ElementRef).nativeElement;

  ngOnInit(): void {
    statusClasses(this, this.hostElement);
  }
}

/** `<div formArrayName="items">`: a nested FormArray by name. */
@Directive({
  selector: '[formArrayName]',
  providers: [{ provide: ControlContainer, useExisting: forwardRef(() => FormArrayName) }],
})
export class FormArrayName extends ControlContainer {
  readonly formArrayName = input.required<string | number>();
  private readonly parent = inject(ControlContainer, { skipSelf: true, optional: true });
  readonly formDirective: FormRoot | null = this.parent?.formDirective ?? null;
  readonly control: Signal<FormArray | null> = computed(() => {
    const parent = requireParent(this.parent, 'formArrayName', String(this.formArrayName()));
    const c = controlAt(parent.control(), this.formArrayName());
    return c instanceof FormArray ? c : null;
  });

  private readonly hostElement = inject<ElementRef>(ElementRef).nativeElement;

  ngOnInit(): void {
    statusClasses(this, this.hostElement);
  }
}

/** `<input formControlName="email">`: a control of the enclosing group or array. */
@Directive({ selector: '[formControlName]' })
export class FormControlName extends NgControl {
  readonly formControlName = input.required<string | number>();
  private readonly parent = inject(ControlContainer, { optional: true });
  readonly name: Signal<string | number | null> = computed(() => this.formControlName());
  readonly control: Signal<FormControl | null> = computed(() => {
    const parent = requireParent(this.parent, 'formControlName', String(this.formControlName()));
    const c = controlAt(parent.control(), this.formControlName());
    if (c !== null && !(c instanceof FormControl)) {
      throw new Error(
        `LIPI-F013: formControlName '${String(this.formControlName())}' refers to a group or array; use formGroupName or formArrayName.`,
      );
    }
    return c;
  });

  constructor() {
    super();
    registerWithForm(this, this.parent);
  }
}

/** `<input [formControl]="control">`: a standalone FormControl. */
@Directive({ selector: '[formControl]', exportAs: 'ngForm' })
export class FormControlDirective extends NgControl {
  readonly formControl = input.required<FormControl>();
  readonly name: Signal<string | number | null> = signal(null);
  readonly control: Signal<FormControl> = computed(() => this.formControl());
}

// ---------------------------------------------------------------------------
// Template-driven forms
// ---------------------------------------------------------------------------

/** Options for `NgForm`, bound with `[ngFormOptions]`. */
export interface NgFormOptions {
  readonly updateOn?: UpdateOn;
}

/**
 * Template-driven form: every `<form>` (unless it has `ngNoForm` or
 * `[formGroup]`), `<ng-form>` and `[ngForm]`. Child `ngModel`s with a
 * `name` become controls of its FormGroup.
 */
@Directive({
  selector: 'form:not([ngNoForm]):not([formGroup]),ng-form,[ngForm]',
  exportAs: 'ngForm',
  providers: [{ provide: ControlContainer, useExisting: forwardRef(() => NgForm) }],
})
export class NgForm extends FormRootBase {
  readonly ngFormOptions = input<NgFormOptions>({});
  readonly ngSubmit = output<Event>();
  /** The form's FormGroup (controls are added by ngModel and ngModelGroup). */
  readonly form = new FormGroup({});
  readonly control: Signal<FormGroup> = signal(this.form);

  override ngOnInit(): void {
    super.ngOnInit();
    effect(() => {
      const updateOn = this.ngFormOptions().updateOn;
      untracked(() => {
        this.form.setUpdateOn(updateOn);
      });
    });
  }
}

/** Adds `control` to `parent`'s group under `name` while the directive lives. */
function registerControl(
  parent: ControlContainer,
  name: Signal<string | number | null | undefined>,
  control: AbstractControl,
  what: string,
): void {
  effect((onCleanup) => {
    const key = name();
    const group = parent.control();
    // undefined: deliberately not registered (standalone).
    if (key === undefined) return;
    if (key === null || key === '' || !(group instanceof FormGroup)) {
      if (group instanceof FormGroup) {
        throw new Error(
          `LIPI-F014: ${what} inside a form needs a 'name' (or [ngModelOptions]="{ standalone: true }").`,
        );
      }
      return;
    }
    untracked(() => {
      group.setControl(String(key), control);
    });
    onCleanup(() => {
      untracked(() => {
        if (group.controls[String(key)] === control) group.removeControl(String(key));
      });
    });
  });
}

/** `<div ngModelGroup="address">`: a nested group in a template-driven form. */
@Directive({
  selector: '[ngModelGroup]',
  exportAs: 'ngModelGroup',
  providers: [{ provide: ControlContainer, useExisting: forwardRef(() => NgModelGroup) }],
})
export class NgModelGroup extends ControlContainer {
  readonly ngModelGroup = input.required<string>();
  private readonly parent = inject(ControlContainer, { skipSelf: true, optional: true });
  readonly formDirective: FormRoot | null = this.parent?.formDirective ?? null;
  readonly group = new FormGroup({});
  readonly control: Signal<FormGroup> = signal(this.group);

  private readonly hostElement = inject<ElementRef>(ElementRef).nativeElement;

  constructor() {
    super();
    if (this.parent === null)
      throw new Error(
        'LIPI-F015: ngModelGroup must be inside a <form> (with FormsModule imported) or another ngModelGroup.',
      );
  }

  ngOnInit(): void {
    if (this.parent !== null) {
      registerControl(
        this.parent,
        computed(() => this.ngModelGroup()),
        this.group,
        'ngModelGroup',
      );
    }
    statusClasses(this, this.hostElement);
  }
}

/** Options for `NgModel`, bound with `[ngModelOptions]`. */
export interface NgModelOptions {
  /** Name in the form (instead of the `name` attribute). */
  readonly name?: string;
  /** Don't register with the enclosing form. */
  readonly standalone?: boolean;
  readonly updateOn?: UpdateOn;
}

/**
 * `[(ngModel)]="value"`: two-way binding through a FormControl. Inside a
 * form, the control is registered under `name`.
 */
@Directive({
  selector: '[ngModel]:not([formControlName]):not([formControl])',
  exportAs: 'ngModel',
})
export class NgModel extends NgControl {
  readonly model = input<unknown>(undefined, { alias: 'ngModel' });
  readonly nameInput = input<string | null>(null, { alias: 'name' });
  readonly isDisabled = input<boolean | '' | null | undefined>(undefined, { alias: 'disabled' });
  readonly ngModelOptions = input<NgModelOptions>({});
  /**
   * Emits view changes (the second half of `[(ngModel)]`). Typed `any`, like
   * the bound value, so `[(ngModel)]` works with a field or signal of any type.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the model value is untyped by design
  readonly update = output<any>({ alias: 'ngModelChange' });

  /** The FormControl this directive owns. */
  readonly formControl = new FormControl<unknown>(undefined);
  readonly control: Signal<FormControl> = signal(this.formControl);
  private readonly parent = inject(ControlContainer, { optional: true });
  readonly name: Signal<string | null> = computed(
    () => this.ngModelOptions().name ?? this.nameInput(),
  );
  /** The first model value: what a form reset returns to. */
  private initial: { value: unknown } | null = null;

  constructor() {
    super();
    if (this.parent !== null) registerWithForm(this, this.parent);
  }

  override ngOnInit(): void {
    effect(() => {
      const updateOn = this.ngModelOptions().updateOn;
      untracked(() => {
        this.formControl.setUpdateOn(updateOn);
      });
    });
    // Model → control.
    effect(() => {
      const value = this.model();
      this.initial ??= { value };
      untracked(() => {
        if (!Object.is(value, this.formControl.value())) this.formControl.setValue(value);
      });
    });
    effect(() => {
      const disabled = this.isDisabled();
      const off = disabled === '' || disabled === true;
      untracked(() => {
        if (disabled === undefined) return;
        if (off) this.formControl.disable();
        else this.formControl.enable();
      });
    });
    const parent = this.parent;
    if (parent !== null) {
      const standalone = computed(() => this.ngModelOptions().standalone === true);
      registerControl(
        parent,
        computed(() => (standalone() ? undefined : this.name())),
        this.formControl,
        'ngModel',
      );
    }
    super.ngOnInit();
  }

  protected override viewToModelUpdate(value: unknown): void {
    this.update.emit(value);
  }

  /**
   * A form reset returns to the first model value (unless the reset gave
   * this control a value) and reports it through `ngModelChange`, so the
   * model and the view agree. Standalone controls aren't reset.
   */
  override afterFormReset(value: Readonly<Record<string, unknown>> | undefined): void {
    if (untracked(this.ngModelOptions).standalone === true) return; // not part of the form
    const name = untracked(this.name);
    const given = value !== undefined && name !== null && name in value;
    if (!given && this.initial !== null) this.formControl.reset(this.initial.value);
    this.update.emit(untracked(this.formControl.value));
  }
}

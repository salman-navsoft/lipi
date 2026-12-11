# @lipi-js/forms

Reactive and template-driven forms. The form model keeps its state in
signals: `value()`, `status()`, `errors()`, `touched()` and `dirty()` are
read like any other signal, in templates and in `computed()`.

Dependencies: `@lipi-js/core`.

## Reactive forms

```ts
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@lipi-js/forms';

@Component({
  selector: 'app-signup',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" (ngSubmit)="save()">
      <input formControlName="email" />
      @if (form.controls.email.touched() && form.controls.email.invalid()) {
        <p>Enter a valid email.</p>
      }
      <div formGroupName="address"><input formControlName="city" /></div>
      <button [disabled]="form.invalid()">Save</button>
    </form>
  `,
})
export class Signup {
  form = new FormGroup({
    email: new FormControl('', [Validators.required, Validators.email]),
    address: new FormGroup({ city: new FormControl('') }),
  });
  save() {
    console.log(this.form.getRawValue()); // { email: string; address: { city: string } }
  }
}
```

### The model

| Class         | Holds           | Notes                                                                                               |
| ------------- | --------------- | --------------------------------------------------------------------------------------------------- |
| `FormControl` | one value       | `reset()` returns to the **initial** value (Angular's `nonNullable: true`), or to the value passed. |
| `FormGroup`   | named controls  | `value()` leaves out disabled controls (typed `Partial`); `getRawValue()` includes them.            |
| `FormArray`   | an ordered list | `at`, `push`, `insert`, `removeAt`, `setControl`, `clear`, `length()`.                              |

Shared API (`AbstractControl`):

- **Signals:** `value`, `status` (`VALID`, `INVALID`, `PENDING`, `DISABLED`),
  `errors`, `valid`, `invalid`, `pending`, `disabled`, `enabled`, `touched`,
  `untouched`, `dirty`, `pristine`.
- **Values:** `setValue` (a group or array needs every key/index,
  `LIPI-F002`), `patchValue`, `reset`, `getRawValue`.
- **State:** `markAsTouched`, `markAllAsTouched`, `markAsUntouched`,
  `markAsDirty`, `markAsPristine`, `disable`, `enable`.
- **Validators:** `setValidators`, `addValidators`, `removeValidators`,
  `clearValidators`, `hasValidator`, and the same for async validators.
- **Lookup:** `get('address.city')` or `get(['items', 0])`, `hasError(code,
path?)`, `getError(code, path?)`, `parent`, `root`.
- A group or array is `touched`/`dirty` when it or any descendant is, and
  `DISABLED` when all its children are.

**Validation is reactive.** Synchronous errors are a `computed()` over the
validators, so a validator that reads a signal (a limit, another control)
updates by itself. A group validator sees its children's values (cross-field
rules).

**Async validators** get the control and an `AbortSignal`:

```ts
const available: AsyncValidatorFn = (control, signal) =>
  fetch(`/api/users/${control.value()}`, { signal }).then((r) => (r.ok ? { taken: true } : null));
new FormControl('', { validators: Validators.required, asyncValidators: available });
```

They run only when the synchronous validators pass. The control is
`PENDING` meanwhile. A newer value aborts the previous run, and its result
is ignored. A rejected promise sets `{ asyncValidator: error }` instead of
leaving the control pending. When a child changes, its ancestors' async
validators run again (unless `{ onlySelf: true }`).

### Validators

`Validators.required`, `requiredTrue`, `email`, `min(n)`, `max(n)`,
`minLength(n)`, `maxLength(n)`, `pattern(string | RegExp)`, `compose([...])`,
`nullValidator`. Empty values (null, `''`, `[]`) pass every validator except
`required` and `requiredTrue`. A string pattern must match the whole value.
Error shapes match Angular's (for example `{ minlength: { requiredLength,
actualLength } }`).

### Directives (`ReactiveFormsModule`)

`[formGroup]` (exports `ngForm`; `(ngSubmit)`; `submitted()`),
`formGroupName`, `formArrayName`, `formControlName`, `[formControl]`.

## Template-driven forms (`FormsModule`)

```html
<form #f="ngForm" (ngSubmit)="save(f.value())">
  <input name="email" [(ngModel)]="email" required email #e="ngModel" />
  @if (e.touched() && e.invalid()) {
  <p>Enter a valid email.</p>
  }
  <div ngModelGroup="prefs">
    <input type="checkbox" name="news" [(ngModel)]="news" />
  </div>
  <button [disabled]="f.invalid()">Save</button>
</form>
```

- `[(ngModel)]` works with signals (`email = signal('')`) and plain fields.
- Inside a form, `ngModel` needs a `name` (`LIPI-F014`). Use
  `[ngModelOptions]="{ standalone: true }"` to keep it out of the form, or
  `{ name: '…' }` to set the name.
- `[disabled]` on an `ngModel` element disables the control.
- `ngForm` matches every `<form>` unless it has `ngNoForm` or `[formGroup]`;
  `<ng-form>` and `[ngForm]` also work.
- **Validator attributes:** `required` (on checkboxes: must be checked),
  `email`, `minlength`, `maxlength`, `pattern`, `min` and `max` (number
  inputs). They also work with `formControlName` and `[formControl]`. Bound
  values update validity: `[minlength]="min()"`.

## Both styles

- **`updateOn`:** `'change'` (default), `'blur'` or `'submit'`, on a control,
  group, `[ngModelOptions]` or `[ngFormOptions]`. Children inherit it.
  Pending values are committed on blur or on submit.
- **Submit and reset:** form directives call `preventDefault()` on `submit`
  (except `method="dialog"`) and on `reset`, which resets the model, so the
  model's initial values win over the HTML defaults. Forms get
  `novalidate` unless they have `ngNativeValidate`, because browser
  validation would block the `submit` event.
- **Status classes:** control, group and form elements get `ng-valid`,
  `ng-invalid`, `ng-pending`, `ng-touched`, `ng-untouched`, `ng-dirty` and
  `ng-pristine`.
- **Template state:** `ngModel`, `formControlName`, `[formControl]` and the
  containers expose `control()` and the signals `value`, `status`,
  `errors`, `valid`, `invalid`, `pending`, `disabled`, `touched`,
  `untouched`, `dirty`, `pristine`, plus `hasError` and `getError`.

## Value accessors

Built in, in both modules: text inputs and textareas (`DefaultValueAccessor`,
also `[ngDefaultControl]`), number and range inputs (numbers, `null` when
empty), checkboxes (booleans), radios (`[value]` of the checked one, any
type), `<select>` (`[ngValue]` for any value, or `value`), and
`<select multiple>` (arrays).

- **Text and number input:** a value that came from the view isn't written
  back to it, so the caret doesn't jump, and an unfinished number such as
  `12.` isn't erased.
- **IME composition:** while an input method composes text (Devanagari,
  CJK, …), the text accessor waits for `compositionend`. On Android, which
  reports composition differently, it doesn't wait.

**Custom controls** implement `ControlValueAccessor` and provide it:

```ts
@Component({
  selector: 'app-rating',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => Rating), multi: true }],
  template: `…`,
})
export class Rating implements ControlValueAccessor {
  writeValue(value: unknown) { … }
  registerOnChange(fn: (value: unknown) => void) { … }
  registerOnTouched(fn: () => void) { … }
  setDisabledState(disabled: boolean) { … } // optional
}
```

Then `<app-rating [(ngModel)]="stars" />` or `formControlName="stars"` work.
When several accessors match an element, a custom one wins over a built-in
one, which wins over `DefaultValueAccessor`. Two custom or two built-in
accessors on one element are an error (`LIPI-F010`).

## Differences from Angular

- State is signals: `control.value()`, `form.invalid()`, `ngModel.touched()`.
  There are no `valueChanges`/`statusChanges` Observables; use `effect()` or
  `computed()`.
- `FormControl.reset()` returns to the initial value (not `null`).
- No `FormBuilder` and no `FormRecord`; construct the classes directly.
- No `{ emitEvent: false }`: signals have no separate event stream.
- `FormsModule`/`ReactiveFormsModule` are declaration groups (arrays), not
  NgModules.

## Error codes

| Code        | Meaning                                                                    |
| ----------- | -------------------------------------------------------------------------- |
| `LIPI-F001` | A control added to a second parent.                                        |
| `LIPI-F002` | `setValue` with missing or unknown keys, or the wrong array length.        |
| `LIPI-F003` | `FormArray.at` out of range.                                               |
| `LIPI-F010` | Several custom (or several built-in) value accessors on one element.       |
| `LIPI-F011` | No value accessor for a control element.                                   |
| `LIPI-F012` | `formControlName`/`formGroupName`/`formArrayName` outside a `[formGroup]`. |
| `LIPI-F013` | `formControlName` naming a group or array.                                 |
| `LIPI-F014` | `ngModel`/`ngModelGroup` inside a form without a `name`.                   |
| `LIPI-F015` | `ngModelGroup` outside a form.                                             |

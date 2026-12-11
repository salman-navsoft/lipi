/**
 * @lipi-js/forms — reactive and template-driven forms with signal-backed state.
 */
import {
  CheckboxControlValueAccessor,
  DefaultValueAccessor,
  NgSelectOption,
  NumberValueAccessor,
  RadioControlValueAccessor,
  RangeValueAccessor,
  SelectControlValueAccessor,
  SelectMultipleControlValueAccessor,
} from './accessors.js';
import {
  CheckboxRequiredValidator,
  EmailValidator,
  MaxLengthValidator,
  MaxValidator,
  MinLengthValidator,
  MinValidator,
  PatternValidator,
  RequiredValidator,
} from './validator-directives.js';
import {
  FormArrayName,
  FormControlDirective,
  FormControlName,
  FormGroupDirective,
  FormGroupName,
  NgForm,
  NgModel,
  NgModelGroup,
} from './directives.js';

export {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  type AbstractControlOptions,
  type AsyncValidatorFn,
  type FormControlStatus,
  type RawValueOf,
  type UpdateOn,
  type UpdateOptions,
  type ValidationErrors,
  type ValidatorFn,
  type ValueOf,
} from './model.js';
export { Validators } from './validators.js';
export {
  CheckboxControlValueAccessor,
  DefaultValueAccessor,
  NG_VALUE_ACCESSOR,
  NgSelectOption,
  NumberValueAccessor,
  provideValueAccessor,
  RadioControlValueAccessor,
  RangeValueAccessor,
  SelectControlValueAccessor,
  SelectMultipleControlValueAccessor,
  type ControlValueAccessor,
} from './accessors.js';
export {
  ControlContainer,
  FormArrayName,
  FormControlDirective,
  FormControlName,
  FormGroupDirective,
  FormGroupName,
  NgControl,
  NgForm,
  NgModel,
  NgModelGroup,
  type FormRoot,
  type NgFormOptions,
  type NgModelOptions,
} from './directives.js';

export {
  CheckboxRequiredValidator,
  EmailValidator,
  MaxLengthValidator,
  MaxValidator,
  MinLengthValidator,
  MinValidator,
  NG_ASYNC_VALIDATORS,
  NG_VALIDATORS,
  PatternValidator,
  RequiredValidator,
  type AsyncValidator,
  type Validator,
} from './validator-directives.js';

/** Validator directives (`required`, `minlength`, …), shared by both form styles. */
export const VALIDATOR_DIRECTIVES = [
  RequiredValidator,
  CheckboxRequiredValidator,
  EmailValidator,
  MinLengthValidator,
  MaxLengthValidator,
  PatternValidator,
  MinValidator,
  MaxValidator,
] as const;

/** Value accessors, shared by both form styles. */
export const VALUE_ACCESSORS = [
  DefaultValueAccessor,
  NumberValueAccessor,
  RangeValueAccessor,
  CheckboxControlValueAccessor,
  RadioControlValueAccessor,
  SelectControlValueAccessor,
  SelectMultipleControlValueAccessor,
  NgSelectOption,
] as const;

/** Template-driven forms: `imports: [FormsModule]` gives ngForm, ngModel, ngModelGroup and the accessors. */
export const FormsModule = [
  NgForm,
  NgModel,
  NgModelGroup,
  VALUE_ACCESSORS,
  VALIDATOR_DIRECTIVES,
] as const;

/** Reactive forms: `imports: [ReactiveFormsModule]` gives formGroup, formControl(Name), formGroupName, formArrayName and the accessors. */
export const ReactiveFormsModule = [
  FormGroupDirective,
  FormControlDirective,
  FormControlName,
  FormGroupName,
  FormArrayName,
  VALUE_ACCESSORS,
  VALIDATOR_DIRECTIVES,
] as const;

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

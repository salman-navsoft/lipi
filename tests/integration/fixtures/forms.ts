import { Component, forwardRef, signal } from '@lipi-js/core';
import {
  FormArray,
  FormControl,
  FormGroup,
  FormsModule,
  NG_VALUE_ACCESSOR,
  ReactiveFormsModule,
  Validators,
  type ControlValueAccessor,
} from '@lipi-js/forms';

/** Reactive form covering every accessor, nesting and arrays. */
@Component({
  selector: 'x-reactive',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" (ngSubmit)="submits.push(form.getRawValue())" #f="ngForm">
      <input id="name" formControlName="name" />
      <input id="age" type="number" formControlName="age" />
      <input id="agree" type="checkbox" formControlName="agree" />
      <select id="color" formControlName="color">
        @for (c of colors; track c.id) {
          <option [ngValue]="c">{{ c.label }}</option>
        }
      </select>
      <input id="size-s" type="radio" formControlName="size" [value]="'s'" name="size" />
      <input id="size-m" type="radio" formControlName="size" [value]="'m'" name="size" />
      <select id="tags" multiple formControlName="tags">
        <option value="a">A</option>
        <option value="b">B</option>
        <option value="c">C</option>
      </select>
      <div formGroupName="address" id="address">
        <input id="city" formControlName="city" />
      </div>
      <div formArrayName="phones">
        @for (p of phones.controls; track p; let i = $index) {
          <input class="phone" [formControlName]="i" />
        }
      </div>
      <button id="submit" type="submit">Save</button>
      <button id="reset" type="reset">Reset</button>
      <span id="state">{{ f.valid() }}|{{ f.submitted() }}</span>
    </form>
    <input id="solo" [formControl]="solo" />
  `,
})
export class ReactiveFormComponent {
  colors = [
    { id: 1, label: 'Red' },
    { id: 2, label: 'Blue' },
  ];
  phones = new FormArray([new FormControl('111')]);
  form = new FormGroup({
    name: new FormControl('Ada', [Validators.required, Validators.minLength(2)]),
    age: new FormControl<number | null>(36),
    agree: new FormControl(false),
    color: new FormControl<{ id: number; label: string } | null>(null),
    size: new FormControl('m'),
    tags: new FormControl<string[]>(['b']),
    address: new FormGroup({ city: new FormControl('London') }),
    phones: this.phones,
  });
  solo = new FormControl('solo');
  submits: unknown[] = [];
}

/** Template-driven form with validator directives, groups and two-way binding. */
@Component({
  selector: 'x-template',
  imports: [FormsModule],
  template: `
    <form #f="ngForm" (ngSubmit)="submitted.set(f.value())">
      <input id="email" name="email" [(ngModel)]="email" required email #e="ngModel" />
      @if (e.touched() && e.hasError('email')) {
        <p id="email-error">Invalid email</p>
      }
      <input id="nick" name="nick" [(ngModel)]="nick" [minlength]="min()" />
      <div ngModelGroup="prefs">
        <input id="news" type="checkbox" name="news" [(ngModel)]="news" />
      </div>
      <input id="locked" name="locked" ngModel="fixed" [disabled]="locked()" />
      <input id="standalone" [(ngModel)]="free" [ngModelOptions]="{ standalone: true }" />
      <input id="lazy" name="lazy" [(ngModel)]="lazy" [ngModelOptions]="{ updateOn: 'blur' }" />
      <input
        id="on-submit"
        name="onSubmit"
        [(ngModel)]="onSubmit"
        [ngModelOptions]="{ updateOn: 'submit' }"
      />
      <span id="form-state">{{ f.valid() }}|{{ f.dirty() }}</span>
    </form>
  `,
})
export class TemplateFormComponent {
  email = signal('');
  nick = 'li';
  min = signal(3);
  news = signal(true);
  locked = signal(true);
  free = signal('x');
  lazy = signal('');
  onSubmit = signal('');
  submitted = signal<unknown>(null);
}

/** A custom control: a component implementing ControlValueAccessor. */
@Component({
  selector: 'x-stars',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => Stars), multi: true }],
  template: `
    @for (n of [1, 2, 3]; track n) {
      <button
        type="button"
        class="star"
        [class.on]="n <= value()"
        [disabled]="disabled()"
        (click)="pick(n)"
      >
        ★
      </button>
    }
  `,
})
export class Stars implements ControlValueAccessor {
  value = signal(0);
  disabled = signal(false);
  private onChange: (v: unknown) => void = () => undefined;
  private onTouched: () => void = () => undefined;
  writeValue(v: unknown): void {
    this.value.set(typeof v === 'number' ? v : 0);
  }
  registerOnChange(fn: (v: unknown) => void): void {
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

@Component({
  selector: 'x-custom',
  imports: [FormsModule, ReactiveFormsModule, Stars],
  template: `
    <x-stars id="model" [(ngModel)]="rating" #r="ngModel" />
    <x-stars id="reactive" [formControl]="control" />
    <span id="rating">{{ rating() }}|{{ r.dirty() }}</span>
  `,
})
export class CustomControlComponent {
  rating = signal(2);
  control = new FormControl(1);
}

/** Controls whose group or array changes shape after the view is created. */
@Component({
  selector: 'x-dynamic-form',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form">
      <div formArrayName="items">
        @for (c of items.controls; track $index) {
          <input class="item" [formControlName]="$index" />
        }
      </div>
      <input id="email" formControlName="email" />
      <input id="late" formControlName="late" />
    </form>
  `,
})
export class DynamicFormComponent {
  items = new FormArray([new FormControl('a'), new FormControl('b')]);
  form = new FormGroup<Record<string, FormControl<string | null> | FormArray>>({
    items: this.items,
    email: new FormControl('old'),
  });
}

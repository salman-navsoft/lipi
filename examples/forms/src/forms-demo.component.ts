import { Component, computed, signal } from '@lipi-js/core';
import {
  FormArray,
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@lipi-js/forms';
import { RatingComponent } from './rating.component.js';
import { passwordsMatch, usernameAvailable } from './validators.js';

@Component({
  selector: 'app-forms',
  imports: [ReactiveFormsModule, FormsModule, RatingComponent],
  templateUrl: './forms-demo.component.html',
  styleUrl: './forms-demo.component.css',
})
export class FormsDemoComponent {
  readonly phones = new FormArray([new FormControl('', Validators.pattern('[0-9 +-]{6,}'))]);
  readonly signup = new FormGroup({
    username: new FormControl('', {
      validators: [Validators.required, Validators.minLength(3)],
      asyncValidators: usernameAvailable,
    }),
    email: new FormControl('', [Validators.required, Validators.email]),
    age: new FormControl<number | null>(null, [Validators.min(13), Validators.max(130)]),
    passwords: new FormGroup(
      {
        password: new FormControl('', [Validators.required, Validators.minLength(8)]),
        confirm: new FormControl(''),
      },
      passwordsMatch,
    ),
    plan: new FormControl('free'),
    rating: new FormControl(3),
    terms: new FormControl(false, Validators.requiredTrue),
    phones: this.phones,
  });
  readonly account = signal<unknown>(null);

  // Template-driven newsletter form.
  readonly newsletterEmail = signal('');
  readonly topics = signal<string[]>(['releases']);
  readonly subscribed = signal<string | null>(null);

  readonly summary = computed(() => JSON.stringify(this.account(), null, 2));

  addPhone(): void {
    this.phones.push(new FormControl('', Validators.pattern('[0-9 +-]{6,}')));
  }

  removePhone(index: number): void {
    this.phones.removeAt(index);
  }

  submitSignup(): void {
    if (this.signup.valid()) {
      this.account.set(this.signup.getRawValue());
    } else {
      this.signup.markAllAsTouched();
    }
  }

  subscribe(email: string): void {
    this.subscribed.set(email);
  }
}

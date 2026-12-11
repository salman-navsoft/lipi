import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { bootstrapApplication, type ApplicationRef } from '@lipi-js/platform-browser';
import { FormsDemoComponent } from './forms-demo.component.js';

let app: ApplicationRef<FormsDemoComponent>;

beforeEach(() => {
  document.body.innerHTML = '<app-forms></app-forms>';
  app = bootstrapApplication(FormsDemoComponent);
});

afterEach(() => {
  app.destroy();
  document.body.innerHTML = '';
});

const signupForm = () => page.getByRole('form', { name: 'Sign up' });
const field = (name: string) => signupForm().getByRole('textbox', { name, exact: true });

async function fillValidSignup(): Promise<void> {
  await userEvent.fill(field('Username'), 'ada');
  await userEvent.fill(field('Email'), 'ada@example.org');
  await userEvent.fill(signupForm().getByLabelText('Password', { exact: true }), 'correct horse');
  await userEvent.fill(signupForm().getByLabelText('Confirm'), 'correct horse');
  await userEvent.click(signupForm().getByRole('checkbox', { name: 'I accept the terms' }));
}

describe('forms example (real browser)', () => {
  it('validates while typing, shows errors after blur, and runs the async check', async () => {
    const username = app.component.instance.signup.controls.username;
    await userEvent.click(field('Username'));
    await userEvent.tab();
    await expect.element(page.getByText('Username is required.')).toBeVisible();
    await userEvent.type(field('Username'), 'li');
    await expect.element(page.getByText('At least 3 characters.')).toBeVisible();
    await userEvent.type(field('Username'), 'pi');
    // "lipi" is taken: PENDING while the (aborted-and-restarted) check runs.
    expect(username.status()).toBe('PENDING');
    await expect.element(page.getByText('That username is taken.')).toBeVisible();
    await userEvent.fill(field('Username'), 'ada');
    await expect.poll(() => username.status()).toBe('VALID');
    await expect.element(field('Username')).toHaveClass(/ng-valid/);
  });

  it('keeps an unfinished number while typing and stores numbers', async () => {
    const age = signupForm().getByRole('spinbutton', { name: 'Age' });
    await userEvent.type(age, '12');
    expect(app.component.instance.signup.controls.age.value()).toBe(12);
    await expect.element(page.getByText('You must be at least 13.')).toBeVisible();
    await userEvent.type(age, '.');
    // The browser reports "" for "12." while typing; the model holds null,
    // and the text the user typed is not overwritten.
    await userEvent.type(age, '5');
    expect(app.component.instance.signup.controls.age.value()).toBe(12.5);
    await expect.element(age).toHaveValue(12.5);
  });

  it('checks a cross-field rule on the password group', async () => {
    await userEvent.fill(signupForm().getByLabelText('Password', { exact: true }), 'secret-123');
    await userEvent.fill(signupForm().getByLabelText('Confirm'), 'secret-12');
    await userEvent.tab();
    await expect.element(page.getByText("Passwords don't match.")).toBeVisible();
    await userEvent.type(signupForm().getByLabelText('Confirm'), '3');
    await expect.element(page.getByText("Passwords don't match.")).not.toBeInTheDocument();
  });

  it('edits a dynamic list of phone numbers', async () => {
    await page.getByRole('button', { name: 'Add phone' }).click();
    await userEvent.fill(page.getByRole('textbox', { name: 'Phone 1' }), '+49 30 123');
    await userEvent.fill(page.getByRole('textbox', { name: 'Phone 2' }), '555 0101');
    expect(app.component.instance.phones.value()).toEqual(['+49 30 123', '555 0101']);
    await page.getByRole('button', { name: 'Remove phone 1' }).click();
    expect(app.component.instance.phones.value()).toEqual(['555 0101']);
    await expect.element(page.getByRole('textbox', { name: 'Phone 1' })).toHaveValue('555 0101');
  });

  it('submits a valid form with radios and a custom rating control', async () => {
    await page.getByRole('button', { name: 'Create account' }).click();
    // Invalid: nothing submitted, and every error is now shown.
    await expect.element(page.getByText('Enter a valid email address.')).toBeVisible();
    expect(app.component.instance.account()).toBeNull();

    await fillValidSignup();
    await page.getByRole('radio', { name: 'Pro' }).click();
    await page.getByRole('button', { name: '5 stars' }).click();
    await expect.poll(() => app.component.instance.signup.status()).toBe('VALID');
    await page.getByRole('button', { name: 'Create account' }).click();
    expect(app.component.instance.account()).toEqual({
      username: 'ada',
      email: 'ada@example.org',
      age: null,
      passwords: { password: 'correct horse', confirm: 'correct horse' },
      plan: 'pro',
      rating: 5,
      terms: true,
      phones: [''],
    });
    await expect.element(page.getByText(/"plan": "pro"/)).toBeVisible();
  });

  it('runs a template-driven form with [(ngModel)], validator attributes and select multiple', async () => {
    const form = page.getByRole('form', { name: 'Newsletter' });
    const submit = form.getByRole('button', { name: 'Subscribe' });
    await expect.element(submit).toBeDisabled();
    await userEvent.fill(form.getByRole('textbox', { name: 'Newsletter email' }), 'not-an-email');
    await userEvent.tab();
    await expect.element(page.getByText('A valid email is required.')).toBeVisible();
    await userEvent.fill(form.getByRole('textbox', { name: 'Newsletter email' }), 'me@lipi.dev');
    expect(app.component.instance.newsletterEmail()).toBe('me@lipi.dev');
    await userEvent.selectOptions(form.getByRole('listbox', { name: 'Topics' }), [
      'tutorials',
      'events',
    ]);
    expect(app.component.instance.topics()).toEqual(['tutorials', 'events']);
    await expect.element(submit).toBeEnabled();
    await submit.click();
    await expect
      .element(page.getByText('Subscribed me@lipi.dev to tutorials, events.'))
      .toBeVisible();
  });
});

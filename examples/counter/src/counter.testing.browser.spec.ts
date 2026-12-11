/** The same component tested with @lipi-js/testing, in a real browser. */
import { afterEach, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { cleanup, render } from '@lipi-js/testing';
import { CounterComponent } from './counter.component.js';

afterEach(cleanup);

it('counts clicks and shows the limit message (render + real user events)', async () => {
  const fixture = render(CounterComponent);
  expect(fixture.text('h1')).toBe('Welcome to LIPI');
  const button = page.getByRole('button', { name: 'Increase' });
  for (let i = 0; i < 11; i++) await userEvent.click(button);
  expect(fixture.instance.count()).toBe(11);
  await expect.element(page.getByText('Maximum reached!')).toBeVisible();
  expect(fixture.text('h2')).toBe('Count: 11');
});

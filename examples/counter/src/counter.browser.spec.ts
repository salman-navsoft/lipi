import { afterEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { bootstrapApplication, type ApplicationRef } from '@lipi-js/platform-browser';
import { CounterComponent } from './counter.component.js';

let app: ApplicationRef<CounterComponent> | undefined;

afterEach(() => {
  app?.destroy();
  document.body.innerHTML = '';
});

describe('counter example (real browser)', () => {
  it('renders and reacts to real clicks', async () => {
    document.body.innerHTML = '<app-counter>Loading…</app-counter>';
    app = bootstrapApplication(CounterComponent);

    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('Welcome to LIPI');
    await expect.element(page.getByRole('heading', { level: 2 })).toHaveTextContent('Count: 0');

    const button = page.getByRole('button', { name: 'Increase' });
    for (let i = 0; i < 3; i++) await button.click();
    await expect.element(page.getByRole('heading', { level: 2 })).toHaveTextContent('Count: 3');
    expect(document.querySelector('p')).toBeNull();
  });

  it('shows the maximum message after more than 10 clicks', async () => {
    document.body.innerHTML = '<app-counter></app-counter>';
    app = bootstrapApplication(CounterComponent);
    const button = page.getByRole('button', { name: 'Increase' });
    for (let i = 0; i < 11; i++) await button.click();
    await expect.element(page.getByText('Maximum reached!')).toBeVisible();
    await expect.element(page.getByRole('heading', { level: 2 })).toHaveTextContent('Count: 11');
  });

  it('updates only the changed text node', async () => {
    document.body.innerHTML = '<app-counter></app-counter>';
    app = bootstrapApplication(CounterComponent);
    const h1 = document.querySelector('h1');
    const button = document.querySelector('button');
    // Real clicks are asynchronous: records may be delivered to the callback
    // before takeRecords() runs, so collect both.
    const records: MutationRecord[] = [];
    const observer = new MutationObserver((batch) => records.push(...batch));
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    await page.getByRole('button', { name: 'Increase' }).click();
    await expect.element(page.getByRole('heading', { level: 2 })).toHaveTextContent('Count: 1');
    records.push(...observer.takeRecords());
    observer.disconnect();
    expect(records).toHaveLength(1);
    expect(records[0]?.type).toBe('characterData');
    expect(document.querySelector('h1')).toBe(h1);
    expect(document.querySelector('button')).toBe(button);
  });

  it('removes all listeners and DOM on destroy', () => {
    document.body.innerHTML = '<app-counter></app-counter>';
    app = bootstrapApplication(CounterComponent);
    const instance = app.component.instance;
    const button = document.querySelector('button') as HTMLButtonElement;
    app.destroy();
    expect(document.querySelector('app-counter')?.innerHTML).toBe('');
    button.click();
    expect(instance.count()).toBe(0);
  });
});

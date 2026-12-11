import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { bootstrapApplication, type ApplicationRef } from '@lipi-js/platform-browser';
import { TodoAppComponent } from './todo-app.component.js';
import { TodoStore } from './todo.store.js';

let app: ApplicationRef<TodoAppComponent>;

beforeEach(() => {
  document.body.innerHTML = '<app-todos></app-todos>';
  app = bootstrapApplication(TodoAppComponent);
});

afterEach(() => {
  app.destroy();
  document.body.innerHTML = '';
});

const titles = (): string[] =>
  [...document.querySelectorAll('li .title')].map((el) => el.textContent);
const count = (): string => document.querySelector('.count')?.textContent ?? '';

describe('todo example (compiled templates, real browser)', () => {
  it('renders the initial list', () => {
    expect(document.querySelector('h1')?.textContent).toBe('Todos');
    expect(titles()).toEqual(['Learn LIPI signals', 'Build a todo app']);
    expect(count()).toBe('1 item left');
  });

  it('adds a todo with Enter and clears the input', async () => {
    const input = page.getByRole('textbox', { name: 'New todo' });
    await userEvent.fill(input, 'Write tests');
    await userEvent.keyboard('{Enter}');
    expect(titles()).toEqual(['Learn LIPI signals', 'Build a todo app', 'Write tests']);
    expect(count()).toBe('2 items left');
    await expect.element(input).toHaveValue('');
  });

  it('ignores Enter with a modifier key', async () => {
    await userEvent.fill(page.getByRole('textbox', { name: 'New todo' }), 'Nope');
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    expect(titles()).toHaveLength(2);
  });

  it('toggles a todo: child output → parent state → child input and host class', async () => {
    const second = document.querySelectorAll('li[app-todo-item]')[1] as HTMLLIElement;
    await userEvent.click(second.querySelector('input[type="checkbox"]') as HTMLInputElement);
    expect(count()).toBe('0 items left');
    expect(second.classList.contains('completed')).toBe(true);
    expect(second.querySelector('.title')?.classList.contains('done')).toBe(true);
    await expect.element(page.getByRole('button', { name: 'Clear completed (2)' })).toBeVisible();
  });

  it('filters through two-way binding with model()', async () => {
    await page.getByRole('button', { name: 'active', exact: true }).click();
    expect(app.component.instance.filter()).toBe('active');
    expect(titles()).toEqual(['Build a todo app']);
    await page.getByRole('button', { name: 'done', exact: true }).click();
    expect(titles()).toEqual(['Learn LIPI signals']);
    expect(document.querySelector('button.selected')?.textContent.trim()).toBe('done');
  });

  it('removes todos and shows the empty state', async () => {
    await page.getByRole('button', { name: 'Delete Learn LIPI signals' }).click();
    await page.getByRole('button', { name: 'Delete Build a todo app' }).click();
    expect(titles()).toEqual([]);
    await expect.element(page.getByText('Nothing here.')).toBeVisible();
    expect(count()).toBe('0 items left');
    expect(document.querySelector('.clear')).toBeNull();
  });

  it('keeps state in an injected root service', async () => {
    const store = app.component.instance.store;
    expect(app.injector.get(TodoStore)).toBe(store);
    store.add('From the service');
    await expect.element(page.getByText('From the service')).toBeVisible();
    expect(count()).toBe('2 items left');
  });

  it('scopes component styles to the component', () => {
    const doneTitle = document.querySelector('li .title.done') as HTMLElement;
    expect(getComputedStyle(doneTitle).textDecorationLine).toBe('line-through');
    const outside = document.createElement('span');
    outside.className = 'done';
    document.body.appendChild(outside);
    expect(getComputedStyle(outside).textDecorationLine).toBe('none');
    expect(getComputedStyle(document.querySelector('app-todos') as Element).display).toBe('block');
  });
});

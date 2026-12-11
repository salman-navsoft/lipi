import { Injectable, computed, signal } from '@lipi-js/core';
import type { Todo } from './todo.js';

/** Application state for the todo list, shared through dependency injection. */
@Injectable({ providedIn: 'root' })
export class TodoStore {
  private nextId = 3;
  readonly todos = signal<readonly Todo[]>([
    { id: 1, title: 'Learn LIPI signals', done: true },
    { id: 2, title: 'Build a todo app', done: false },
  ]);
  readonly remaining = computed(() => this.todos().filter((t) => !t.done).length);
  readonly completed = computed(() => this.todos().length - this.remaining());

  add(title: string): void {
    const trimmed = title.trim();
    if (trimmed === '') return;
    this.todos.update((list) => [...list, { id: this.nextId++, title: trimmed, done: false }]);
  }

  toggle(id: number): void {
    this.todos.update((list) => list.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  }

  remove(id: number): void {
    this.todos.update((list) => list.filter((t) => t.id !== id));
  }

  clearCompleted(): void {
    this.todos.update((list) => list.filter((t) => !t.done));
  }
}

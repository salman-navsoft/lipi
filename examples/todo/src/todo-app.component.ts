import { Component, computed, inject, signal } from '@lipi-js/core';
import { FilterBarComponent } from './filter-bar.component.js';
import { TodoItemComponent } from './todo-item.component.js';
import type { Filter } from './todo.js';
import { TodoStore } from './todo.store.js';

@Component({
  selector: 'app-todos',
  templateUrl: './todo-app.component.html',
  styleUrl: './todo-app.component.css',
  imports: [TodoItemComponent, FilterBarComponent],
})
export class TodoAppComponent {
  readonly store = inject(TodoStore);
  title = 'Todos';
  filter = signal<Filter>('all');

  visible = computed(() => {
    const filter = this.filter();
    return this.store
      .todos()
      .filter((t) => (filter === 'all' ? true : filter === 'done' ? t.done : !t.done));
  });
}

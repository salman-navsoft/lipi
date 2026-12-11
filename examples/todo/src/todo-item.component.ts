import { Component, input, output } from '@lipi-js/core';
import type { Todo } from './todo.js';

/** One row of the list. Its host is the `<li>` it is placed on (attribute selector). */
@Component({
  selector: 'li[app-todo-item]',
  templateUrl: './todo-item.component.html',
  styleUrl: './todo-item.component.css',
})
export class TodoItemComponent {
  todo = input.required<Todo>();
  toggle = output();
  remove = output();
}

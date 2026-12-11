import { Component, model } from '@lipi-js/core';
import type { Filter } from './todo.js';

/** Two-way bindable filter: `<app-filter-bar [(filter)]="…" />`. */
@Component({
  selector: 'app-filter-bar',
  template: `
    @for (option of options; track option) {
      <button type="button" [class.selected]="filter() === option" (click)="filter.set(option)">
        {{ option }}
      </button>
    }
  `,
  styles: ['.selected { font-weight: 700; }', 'button { margin-right: 4px; }'],
})
export class FilterBarComponent {
  readonly options: readonly Filter[] = ['all', 'active', 'done'];
  filter = model<Filter>('all');
}

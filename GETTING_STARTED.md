# Getting started

This guide builds a small task list: a component with signals, a child
component with inputs and outputs, a service, a lazily loaded route, a form
and a test. It takes about 15 minutes. It assumes you know TypeScript;
knowing Angular helps but isn't needed.

## 1. Create a project

The packages are not on npm yet, so create the project from a checkout of
this repository (see [INSTALLATION.md](INSTALLATION.md) for details):

```bash
# in the LIPI checkout, after pnpm install && pnpm build
node packages/cli/dist/bin.js new tasks --router --skip-install \
  --package-manager pnpm --lipi-source "$PWD" --directory ../tasks
# This guide also uses forms and the test utilities:
(L="$PWD"; cd ../tasks && npm pkg set "dependencies.@lipi-js/forms=link:$L/packages/forms" \
  "devDependencies.@lipi-js/testing=link:$L/packages/testing")
pnpm install --dir ../tasks
cd ../tasks
pnpm dev
```

Open the printed URL: you see the starter app with a Home and an About page.

> Add `@lipi-js/*` packages that link to a checkout before the first install, as
> above: in this setup, a later `pnpm add link:…` removes the `lipi` command
> from `node_modules/.bin`. With the published packages, `npm install` or
> `pnpm add` works at any time.

| File                      | What it is                                                        |
| ------------------------- | ----------------------------------------------------------------- |
| `src/main.ts`             | Starts the app: `bootstrapApplication(AppComponent, …)`           |
| `src/app/app.component.*` | The root component: class, template (`.html`) and styles (`.css`) |
| `src/app/app.routes.ts`   | The routes                                                        |
| `vite.config.ts`          | Vite with the `lipi()` plugin, which compiles templates           |
| `lipi.config.ts`          | CLI settings: selector prefix and bundle size budgets             |

## 2. A service with signals

State lives in signals: `signal()` holds a value, `computed()` derives one.
Templates that read them update by themselves when they change. Create
`src/app/tasks/task.store.ts`:

```ts
import { computed, Injectable, signal } from '@lipi-js/core';

export interface Task {
  readonly id: number;
  readonly title: string;
  readonly done: boolean;
}

@Injectable({ providedIn: 'root' })
export class TaskStore {
  private nextId = 1;
  readonly tasks = signal<Task[]>([]);
  readonly remaining = computed(() => this.tasks().filter((t) => !t.done).length);

  add(title: string): void {
    const trimmed = title.trim();
    if (trimmed === '') return;
    this.tasks.update((list) => [...list, { id: this.nextId++, title: trimmed, done: false }]);
  }

  toggle(id: number): void {
    this.tasks.update((list) => list.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  }

  remove(id: number): void {
    this.tasks.update((list) => list.filter((t) => t.id !== id));
  }
}
```

`providedIn: 'root'` makes one shared instance available to any component
that calls `inject(TaskStore)`.

## 3. A component with inputs and outputs

`src/app/tasks/task-item.component.ts` shows one task. `input.required()`
declares an input the parent must bind; `output()` declares an event:

```ts
import { Component, input, output } from '@lipi-js/core';
import type { Task } from './task.store.js';

@Component({
  selector: 'app-task-item',
  template: `
    <label [class.done]="task().done">
      <input type="checkbox" [checked]="task().done" (change)="toggle.emit()" />
      {{ task().title }}
    </label>
    <button type="button" (click)="remove.emit()">Delete</button>
  `,
  styles: ['.done { text-decoration: line-through; }'],
})
export class TaskItemComponent {
  readonly task = input.required<Task>();
  readonly toggle = output();
  readonly remove = output();
}
```

Inputs are signals, so the template reads them with `task()`. Styles are
scoped to the component.

## 4. A page with a form and a list

`src/app/tasks/task-list.page.ts` uses the store, the item component and
`[(ngModel)]` from `@lipi-js/forms` (added in step 1):

```ts
import { Component, inject, signal } from '@lipi-js/core';
import { FormsModule } from '@lipi-js/forms';
import { TaskItemComponent } from './task-item.component.js';
import { TaskStore } from './task.store.js';

@Component({
  selector: 'app-task-list',
  imports: [FormsModule, TaskItemComponent],
  template: `
    <h2>Tasks ({{ store.remaining() }} left)</h2>
    <form (ngSubmit)="add()">
      <input name="title" [(ngModel)]="title" placeholder="What needs doing?" required />
      <button type="submit" [disabled]="title().trim() === ''">Add</button>
    </form>
    <ul>
      @for (task of store.tasks(); track task.id) {
        <li>
          <app-task-item
            [task]="task"
            (toggle)="store.toggle(task.id)"
            (remove)="store.remove(task.id)"
          />
        </li>
      } @empty {
        <li>Nothing to do.</li>
      }
    </ul>
  `,
})
export default class TaskListPage {
  readonly store = inject(TaskStore);
  readonly title = signal('');

  add(): void {
    this.store.add(this.title());
    this.title.set('');
  }
}
```

The template syntax in brief:

| Syntax                                   | Does                                                                    |
| ---------------------------------------- | ----------------------------------------------------------------------- |
| `{{ expr }}`                             | Text that updates with the signals `expr` reads                         |
| `[prop]="expr"`                          | Binds a property or an input (`[class.x]`, `[attr.x]`, `[style.x]` too) |
| `(event)="statement"`                    | Listens to a DOM event or an output                                     |
| `[(ngModel)]="aSignal"`                  | Two-way binding to a writable signal                                    |
| `@if`, `@for … track`, `@switch`, `@let` | Control flow, compiled to direct DOM updates                            |

Components must list what their template uses in `imports`. If one is
missing, the build stops with an error such as `LIPI-2001: 'app-task-item'
is not a known element`, with the file and line.

Templates are type-checked like the rest of your code. Run `pnpm check`:
a typo such as `{{ task().titel }}` is reported as `LIPI-2030: Property
'titel' does not exist on type 'Task'`, at the line in the template.

## 5. A lazily loaded route

Add the page to `src/app/app.routes.ts`. `loadComponent` loads it on the
first visit, as a separate chunk, using the module's default export:

```ts
import type { Routes } from '@lipi-js/router';
import { HomePage } from './home/home.page.js';

export const routes: Routes = [
  { path: '', component: HomePage, pathMatch: 'full' },
  { path: 'about', loadComponent: () => import('./about/about.page.js') },
  // Loaded on first visit, as a separate chunk (the class is the module's default export).
  { path: 'tasks', loadComponent: () => import('./tasks/task-list.page.js') },
  { path: '**', redirectTo: '' },
];
```

and a link to `src/app/app.component.html`:

```html
<a routerLink="/tasks" routerLinkActive="active">Tasks</a>
```

## 6. A test

`render()` from `@lipi-js/testing` (added in step 1) creates a component for a
test. Add `src/app/tasks/task-list.page.spec.ts`:

```ts
import { expect, it } from 'vitest';
import { render } from '@lipi-js/testing';
import TaskListPage from './task-list.page.js';
import { TaskStore } from './task.store.js';

it('lists tasks and counts the ones left', () => {
  const fixture = render(TaskListPage);
  const store = fixture.inject(TaskStore);
  store.add('Write docs');
  store.add('Ship it');
  expect(fixture.queryAll('li')).toHaveLength(2);
  expect(fixture.text('h2')).toBe('Tasks (2 left)');

  fixture.query<HTMLInputElement>('input[type=checkbox]')?.click();
  expect(fixture.text('h2')).toBe('Tasks (1 left)');
});
```

Run it with `pnpm test`. There is no `detectChanges()`: signal updates reach
the DOM immediately.

## 7. Build for production

```bash
pnpm build
```

`lipi build` type-checks the project first (as `pnpm check` does), then
prints the size of every file, split into what the first page
load needs (`initial`) and what loads later (`lazy`), and fails when the
budgets in `lipi.config.ts` are exceeded. The output is in `dist/`.

## Next steps

- Generate code: `pnpm exec lipi generate component|service|guard|… <name>`.
- Load data: `@lipi-js/http` and `httpResource()` ([README](packages/http/README.md)).
- Server rendering: [examples/ssr](examples/ssr) and
  [@lipi-js/ssr](packages/ssr/README.md).
- Every export: [API_REFERENCE.md](API_REFERENCE.md). Every error code:
  [docs/errors.md](docs/errors.md). Template syntax in full:
  [docs/template-grammar.md](docs/template-grammar.md).
- More examples: [examples/](examples).

import { Component, computed, inject, Injectable, input, signal } from '@lipi-js/core';
import { httpResource } from '@lipi-js/http';
import { ActivatedRoute, RouterOutlet, type Routes } from '@lipi-js/router';

@Injectable({ providedIn: 'root' })
export class Greeter {
  greet(name: string): string {
    return `Hello, ${name}`;
  }
}

@Injectable()
export class Local {
  readonly id = 'local';
}

@Component({
  selector: 'x-counter',
  providers: [Local],
  template: `
    <p class="greeting">{{ greeting() }}</p>
    <button type="button" (click)="count.set(count() + 1)">+</button>
    <span class="count">{{ count() }}</span>
  `,
})
export class CounterComponent {
  readonly name = input('world');
  readonly start = input(0);
  readonly count = signal(0);
  private readonly greeter = inject(Greeter);
  readonly greeting = computed(() => this.greeter.greet(this.name()));
  static destroyed = 0;
  ngOnInit(): void {
    this.count.set(this.start());
  }
  ngOnDestroy(): void {
    CounterComponent.destroyed++;
  }
}

@Component({ selector: 'x-page', template: `<h1>Page {{ id() }}</h1>` })
export class PageComponent {
  private readonly route = inject(ActivatedRoute);
  readonly id = computed(() => this.route.params()['id'] ?? '');
}

export const testRoutes: Routes = [{ path: 'pages/:id', component: PageComponent }];

@Component({ selector: 'x-shell', imports: [RouterOutlet], template: `<router-outlet />` })
export class ShellComponent {}

@Component({
  selector: 'x-users',
  template: `
    @if (users.value(); as list) {
      <ul>
        @for (u of list; track u) {
          <li>{{ u }}</li>
        }
      </ul>
    }
  `,
})
export class UsersComponent {
  readonly users = httpResource<string[]>(() => '/api/users');
}

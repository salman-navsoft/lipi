import { Component, inject, input, RESPONSE_INIT, signal } from '@lipi-js/core';
import { NgIf } from '@lipi-js/common';
import { httpResource } from '@lipi-js/http';
import { ActivatedRoute, RouterLink, RouterOutlet, type Routes } from '@lipi-js/router';
import { computed } from '@lipi-js/core';

@Component({
  selector: 'ssr-badge',
  template: `<span class="badge">{{ label() }}</span>`,
  styles: ['.badge { font-weight: bold; }'],
})
export class Badge {
  label = input('');
}

@Component({
  selector: 'ssr-card',
  template: `<section class="card">
    <h2><ng-content select="[title]" /></h2>
    <div class="body"><ng-content /></div>
  </section>`,
})
export class Card {}

/** Covers text edge cases, blocks, components, projection, a ViewContainerRef directive and events. */
@Component({
  selector: 'ssr-app',
  imports: [Badge, Card, NgIf],
  template: `
    <h1 id="title">{{ title() }}</h1>
    <p id="texts">{{ empty() }}{{ a() }}{{ b() }} tail</p>
    <button id="inc" type="button" (click)="count.set(count() + 1)">{{ count() }}</button>
    @if (show()) {
      <p id="shown">shown {{ count() }}</p>
    } @else {
      <p id="hidden">hidden</p>
    }
    <ul id="list">
      @for (item of items(); track item) {
        <li>
          {{ item }}
          @if (item === 'b') {
            <ssr-badge [label]="'second'" />
          }
        </li>
      } @empty {
        <li>none</li>
      }
    </ul>
    @switch (mode()) {
      @case ('a') {
        <em id="mode">A</em>
      }
      @default {
        <em id="mode">other</em>
      }
    }
    <ssr-card id="card"
      ><span title>Card {{ count() }}</span>
      <p id="projected">body</p></ssr-card
    >
    <div id="ngif"><b *ngIf="show()">directive view</b></div>
  `,
})
export class SsrApp {
  title = signal('Server rendered');
  empty = signal('');
  a = signal('A');
  b = signal('B');
  count = signal(1);
  show = signal(true);
  items = signal(['a', 'b', 'c']);
  mode = signal('a');
}

// -- Routing -----------------------------------------------------------------

@Component({ selector: 'ssr-home', template: `<p id="home">Home</p>` })
export class HomePage {}

@Component({ selector: 'ssr-user', template: `<p id="user">User {{ id() }}</p>` })
export class UserPage {
  private readonly route = inject(ActivatedRoute);
  readonly id = computed(() => this.route.params()['id'] ?? '');
}

@Component({ selector: 'ssr-missing', template: `<p id="missing">Not found</p>` })
export class MissingPage {
  constructor() {
    const response = inject(RESPONSE_INIT, { optional: true });
    if (response) response.status = 404;
  }
}

export const routes: Routes = [
  { path: '', component: HomePage, pathMatch: 'full' },
  { path: 'users/:id', component: UserPage },
  { path: 'people/:id', redirectTo: '/users/:id' },
  { path: 'lazy', loadComponent: () => Promise.resolve(UserPage) },
  { path: '**', component: MissingPage },
];

@Component({
  selector: 'ssr-shell',
  imports: [RouterOutlet, RouterLink],
  template: `<nav><a id="to-user" routerLink="/users/7">User 7</a></nav>
    <main>
      <router-outlet />
      <footer>f</footer>
    </main>`,
})
export class RoutedApp {}

/** The outlet at the template's top level, followed by more content. */
@Component({
  selector: 'ssr-flat',
  imports: [RouterOutlet],
  template: `<router-outlet />
    <p id="after">after</p>`,
})
export class FlatRoutedApp {}

// -- Data --------------------------------------------------------------------

@Component({
  selector: 'ssr-data',
  template: `
    @switch (todos.status()) {
      @case ('resolved') {
        <ul id="todos">
          @for (t of todos.value() ?? []; track t) {
            <li>{{ t }}</li>
          }
        </ul>
      }
      @default {
        <p id="loading">Loading…</p>
      }
    }
  `,
})
export class DataApp {
  readonly todos = httpResource<string[]>(() => '/api/todos');
}

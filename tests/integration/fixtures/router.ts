import { Component, computed, inject, Injectable, InjectionToken, signal } from '@lipi-js/core';
import {
  ActivatedRoute,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
  type Routes,
} from '@lipi-js/router';

/** Provided by the shell component (component tree). */
export const SHELL_NAME = new InjectionToken<string>('SHELL_NAME');

/** Provided by the `users` route (route environment injector). */
@Injectable()
export class UsersApi {
  static created = 0;
  static destroyed = 0;
  constructor() {
    UsersApi.created++;
  }
  name(id: string): string {
    return `User ${id}`;
  }
  ngOnDestroy(): void {
    UsersApi.destroyed++;
  }
}

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  providers: [{ provide: SHELL_NAME, useValue: 'shell' }],
  template: `
    <nav>
      <a
        id="home"
        routerLink="/"
        routerLinkActive="active"
        [routerLinkActiveOptions]="{ exact: true }"
        >Home</a
      >
      <a id="users" routerLink="/users" routerLinkActive="active on" ariaCurrentWhenActive="page"
        >Users</a
      >
      <a id="reversed" routerLinkActive="active" routerLink="/edit">Edit</a>
      <a id="blank" routerLink="/users" target="_blank">New tab</a>
      <a id="query" routerLink="/users" [queryParams]="{ sort: sort() }" fragment="top">Sorted</a>
      <button id="btn" [routerLink]="['/settings', 'profile']">Profile</button>
      <li id="group" routerLinkActive="open" #rla="routerLinkActive">
        <a routerLink="/settings/profile">Profile</a>
        <span id="rla">{{ rla.isActive() }}</span>
      </li>
    </nav>
    <main>
      <router-outlet (activate)="activated.push($event)" (deactivate)="deactivated.push($event)" />
    </main>
  `,
})
export class ShellComponent {
  sort = signal('name');
  activated: object[] = [];
  deactivated: object[] = [];
}

@Component({ selector: 'app-home', template: '<h1>Home</h1>' })
export class HomePage {}

@Component({
  selector: 'app-users',
  imports: [RouterOutlet, RouterLink],
  template: `
    <h1>Users ({{ shell }})</h1>
    @for (id of ids; track id) {
      <a class="user" [routerLink]="id">{{ id }}</a>
    }
    <router-outlet />
  `,
})
export class UsersPage {
  readonly shell = inject(SHELL_NAME);
  readonly api = inject(UsersApi);
  ids = ['1', '2'];
}

@Component({
  selector: 'app-user',
  imports: [RouterLink],
  template: `
    <p class="detail">{{ name() }} #{{ instance }}</p>
    <a id="up" routerLink="..">Up</a>
    <a id="next" [routerLink]="['..', next()]">Next</a>
  `,
})
export class UserDetail {
  static created = 0;
  static destroyed = 0;
  readonly instance = ++UserDetail.created;
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(UsersApi);
  readonly id = computed(() => this.route.params()['id'] ?? '');
  readonly name = computed(() => this.api.name(this.id()));
  readonly next = computed(() => String(Number(this.id()) + 1));
  ngOnDestroy(): void {
    UserDetail.destroyed++;
  }
}

@Component({
  selector: 'app-edit',
  template: `<input id="field" (input)="dirty.set(true)" />`,
})
export class EditPage {
  dirty = signal(false);
}

@Component({
  selector: 'app-profile',
  template: `<p class="profile">Profile of {{ org() }}</p>`,
})
export class ProfilePage {
  private readonly route = inject(ActivatedRoute);
  readonly org = computed(() => this.route.params()['org'] ?? '-');
}

@Component({
  selector: 'app-not-found',
  template: `<p class="missing">No page at /{{ path() }}</p>`,
})
export class NotFoundPage {
  private readonly route = inject(ActivatedRoute);
  readonly path = computed(() => this.route.url().join('/'));
}

@Component({ selector: 'app-broken', template: '<p>never</p>' })
export class BrokenPage {
  constructor() {
    throw new Error('broken page');
  }
}

export const routes: Routes = [
  { path: 'broken', component: BrokenPage },
  { path: '', component: HomePage, pathMatch: 'full' },
  {
    path: 'users',
    component: UsersPage,
    providers: [UsersApi],
    children: [{ path: ':id', component: UserDetail }],
  },
  {
    path: 'edit',
    component: EditPage,
    canDeactivate: [(page: EditPage | null) => page?.dirty() !== true],
  },
  { path: 'settings', children: [{ path: 'profile', component: ProfilePage }] },
  // Componentless parent: its child renders in the shell's outlet and inherits :org.
  { path: 'org/:org', children: [{ path: 'profile', component: ProfilePage }] },
  { path: 'lazy', loadComponent: () => import('./router-lazy.js').then((m) => m.LazyPage) },
  { path: '**', component: NotFoundPage },
];

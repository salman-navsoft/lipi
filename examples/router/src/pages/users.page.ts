import { Component, computed, inject } from '@lipi-js/core';
import { ActivatedRoute, RouterLink, RouterLinkActive, RouterOutlet } from '@lipi-js/router';
import type { User } from '../users.service.js';

@Component({
  selector: 'app-users',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <h1>Users</h1>
    <ul>
      @for (user of users(); track user.id) {
        <li>
          <a [routerLink]="user.id" routerLinkActive="active">{{ user.name }}</a>
        </li>
      }
    </ul>
    <router-outlet />
  `,
})
export class UsersPage {
  private readonly route = inject(ActivatedRoute);
  /** From the `users` resolver. */
  readonly users = computed(() => (this.route.data()['users'] ?? []) as readonly User[]);
}

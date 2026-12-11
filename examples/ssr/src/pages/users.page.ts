import { Component } from '@lipi-js/core';
import { httpResource } from '@lipi-js/http';
import { RouterLink } from '@lipi-js/router';

interface User {
  readonly id: number;
  readonly name: string;
}

@Component({
  selector: 'app-users',
  imports: [RouterLink],
  template: `
    <h1>Users</h1>
    @if (users.value(); as list) {
      <ul aria-label="Users">
        @for (user of list; track user.id) {
          <li>
            <a [routerLink]="['/users', user.id]">{{ user.name }}</a>
          </li>
        }
      </ul>
    } @else if (users.error()) {
      <p role="alert">Could not load users.</p>
    } @else {
      <p role="status">Loading…</p>
    }
  `,
})
export class UsersPage {
  readonly users = httpResource<User[]>(() => '/api/users');
}

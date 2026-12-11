import { Component, computed, inject } from '@lipi-js/core';
import { ActivatedRoute, RouterLink } from '@lipi-js/router';
import type { User } from '../users.service.js';

/** Reused while moving between users: only the route signals change. */
@Component({
  selector: 'app-user-detail',
  imports: [RouterLink],
  template: `
    @if (user(); as user) {
      <article>
        <h2>{{ user.name }}</h2>
        <p class="role">{{ user.role }}</p>
      </article>
    } @else {
      <p class="unknown">No user with id {{ id() }}.</p>
    }
    <a class="next" [routerLink]="['..', nextId()]">Next user</a>
    <a class="up" routerLink="..">Close</a>
  `,
})
export class UserDetailPage {
  private readonly route = inject(ActivatedRoute);
  readonly id = computed(() => this.route.params()['id'] ?? '');
  readonly user = computed(() => this.route.data()['user'] as User | null);
  readonly nextId = computed(() => String((Number(this.id()) % 3) + 1));
}

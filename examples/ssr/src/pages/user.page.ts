import { Component, computed, effect, inject, RESPONSE_INIT } from '@lipi-js/core';
import { httpResource } from '@lipi-js/http';
import { ActivatedRoute } from '@lipi-js/router';

interface User {
  readonly id: number;
  readonly name: string;
}

@Component({
  selector: 'app-user',
  template: `
    @if (user.value(); as u) {
      <h1>{{ u.name }}</h1>
      <p class="id">User #{{ u.id }}</p>
    } @else if (user.error()) {
      <h1>Unknown user</h1>
    } @else {
      <p role="status">Loading…</p>
    }
  `,
})
export class UserPage {
  private readonly route = inject(ActivatedRoute);
  readonly id = computed(() => this.route.params()['id'] ?? '');
  readonly user = httpResource<User>(() => `/api/users/${this.id()}`);

  constructor() {
    // On the server, an unknown user makes the response a 404.
    const response = inject(RESPONSE_INIT, { optional: true });
    if (response) {
      effect(() => {
        // A redirect (302) set by the router wins.
        if (this.user.error() !== undefined && response.status === 200) response.status = 404;
      });
    }
  }
}

import { Component, inject } from '@lipi-js/core';
import { AuthService } from '../auth.service.js';

@Component({
  selector: 'app-admin',
  template: `<h1>Admin</h1>
    <p class="welcome">Welcome, {{ auth.user() }}.</p>`,
})
export class AdminPage {
  readonly auth = inject(AuthService);
}

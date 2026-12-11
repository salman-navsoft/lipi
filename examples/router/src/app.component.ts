import { Component, inject } from '@lipi/core';
import { RouterLink, RouterLinkActive, RouterOutlet, Router } from '@lipi/router';
import { AuthService } from './auth.service.js';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  readonly auth = inject(AuthService);
  readonly router = inject(Router);
}

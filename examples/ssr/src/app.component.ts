import { Component } from '@lipi-js/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@lipi-js/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <nav aria-label="Main">
      <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }"
        >Home</a
      >
      <a routerLink="/users" routerLinkActive="active">Users</a>
    </nav>
    <main><router-outlet /></main>
  `,
  styles: ['a.active { font-weight: bold; }'],
})
export class AppComponent {}

import { Component } from '@lipijs/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@lipijs/router';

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

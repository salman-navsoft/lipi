import { Component } from '@lipi-js/core';
import { RouterLink } from '@lipi-js/router';

@Component({
  selector: 'app-home',
  imports: [RouterLink],
  template: `
    <h1>Home</h1>
    <p>
      Try the <a routerLink="/users/2">second user</a>, an
      <a routerLink="/people/3">old link</a> (redirected), or a
      <a routerLink="/missing/page">missing page</a>.
    </p>
  `,
})
export class HomePage {}

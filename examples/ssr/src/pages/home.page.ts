import { Component, signal } from '@lipi-js/core';

@Component({
  selector: 'app-home',
  template: `
    <h1>Home</h1>
    <p>This page was rendered on the server, then hydrated.</p>
    <button type="button" (click)="count.set(count() + 1)">Clicked {{ count() }} times</button>
  `,
})
export class HomePage {
  readonly count = signal(0);
}

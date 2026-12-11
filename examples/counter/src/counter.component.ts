import { Component, signal } from '@lipi-js/core';

@Component({
  selector: 'app-counter',
  templateUrl: './counter.component.html',
  styleUrl: './counter.component.css',
})
export class CounterComponent {
  title = 'Welcome to LIPI';
  count = signal(0);

  increment(): void {
    this.count.update((value) => value + 1);
  }
}

import { Component, computed, Injectable, input, signal } from '@lipi-js/core';
import { RouterOutlet } from '@lipi-js/router';

@Injectable()
export class CartStore {}

@Component({ selector: 'x-item', template: `<li>{{ label() }}</li>` })
export class ItemComponent {
  readonly label = input('');
}

@Component({
  selector: 'x-cart',
  imports: [ItemComponent],
  providers: [CartStore],
  template: `
    <ul>
      @for (item of items(); track item) {
        <x-item [label]="item" />
      }
    </ul>
    @if (showNote()) {
      <x-item id="note" [label]="'note'" />
    }
  `,
})
export class CartComponent {
  readonly items = signal(['tea', 'milk']);
  readonly showNote = signal(true);
  readonly count = computed(() => this.items().length);
  readonly risky = signal('<img src=x onerror="alert(1)">');
}

@Component({ selector: 'x-routed-shell', imports: [RouterOutlet], template: `<router-outlet />` })
export class RoutedShellComponent {}

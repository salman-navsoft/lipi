import { Component, DestroyRef, Injectable, InjectionToken, inject, signal } from '@lipi-js/core';

export const GREETING = new InjectionToken<string>('GREETING');

@Injectable({ providedIn: 'root' })
export class Counter {
  count = signal(0);
}

/** Not providedIn: must be provided by a component. */
@Injectable()
export class Panel {
  static created = 0;
  static destroyed = 0;
  readonly id = ++Panel.created;
  ngOnDestroy() {
    Panel.destroyed++;
  }
}

@Component({
  selector: 'x-leaf',
  template: '<span class="leaf">{{ panel.id }}|{{ greeting }}|{{ counter.count() }}</span>',
})
export class LeafComponent {
  panel = inject(Panel);
  greeting = inject(GREETING);
  counter = inject(Counter);
}

@Component({
  selector: 'x-section',
  imports: [LeafComponent],
  providers: [Panel],
  template: '<x-leaf /><x-leaf />',
})
export class SectionComponent {}

@Component({
  selector: 'x-di-root',
  imports: [SectionComponent],
  providers: [{ provide: GREETING, useValue: 'hello' }],
  template: `
    <x-section />
    <x-section />
    @if (showExtra()) {
      <x-section class="extra" />
    }
  `,
})
export class DiRootComponent {
  showExtra = signal(false);
  counter = inject(Counter);
  log: string[] = [];
  constructor() {
    inject(DestroyRef).onDestroy(() => this.log.push('destroyed'));
  }
}

import { Component, inject, signal } from '@lipi/core';
import { I18n, TranslatePipe } from '@lipi/i18n';

@Component({
  selector: 'x-i18n',
  imports: [TranslatePipe],
  template: `
    <h1>{{ 'title' | translate }}</h1>
    <p>{{ 'items' | translate: { n: count() } }}</p>
  `,
})
export class I18nComponent {
  readonly i18n = inject(I18n);
  readonly count = signal(1);
}

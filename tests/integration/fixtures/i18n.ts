import { Component, inject, signal } from '@lipijs/core';
import { I18n, TranslatePipe } from '@lipijs/i18n';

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

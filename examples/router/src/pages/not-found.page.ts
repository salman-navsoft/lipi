import { Component, computed, inject } from '@lipi-js/core';
import { ActivatedRoute, RouterLink } from '@lipi-js/router';

@Component({
  selector: 'app-not-found',
  imports: [RouterLink],
  template: `<h1>Not found</h1>
    <p class="missing">Nothing at /{{ path() }}.</p>
    <a routerLink="/">Home</a>`,
})
export class NotFoundPage {
  private readonly route = inject(ActivatedRoute);
  readonly path = computed(() => this.route.url().join('/'));
}

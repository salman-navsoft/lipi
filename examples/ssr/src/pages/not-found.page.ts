import { Component, inject, RESPONSE_INIT } from '@lipi-js/core';

@Component({
  selector: 'app-not-found',
  template: `<h1>Not found</h1>
    <p>Nothing here.</p>`,
})
export class NotFoundPage {
  constructor() {
    const response = inject(RESPONSE_INIT, { optional: true });
    if (response?.status === 200) response.status = 404;
  }
}

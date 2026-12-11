import type { Provider } from '@lipi-js/core';
import { provideRouter, type RouterOptions } from '@lipi-js/router';
import { routes } from './app.routes.js';

export function appProviders(options: RouterOptions = {}): Provider[] {
  return [provideRouter(routes, options)];
}

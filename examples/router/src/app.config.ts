import type { Provider } from '@lipi/core';
import { provideRouter, type RouterOptions } from '@lipi/router';
import { routes } from './app.routes.js';

export function appProviders(options: RouterOptions = {}): Provider[] {
  return [provideRouter(routes, options)];
}

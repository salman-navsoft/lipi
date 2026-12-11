import type { Provider } from '@lipijs/core';
import { provideRouter, type RouterOptions } from '@lipijs/router';
import { routes } from './app.routes.js';

export function appProviders(options: RouterOptions = {}): Provider[] {
  return [provideRouter(routes, options)];
}

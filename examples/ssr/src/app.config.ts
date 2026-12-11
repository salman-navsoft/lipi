import type { Provider } from '@lipi-js/core';
import { provideHttpClient, withHttpTransferCache } from '@lipi-js/http';
import { provideRouter } from '@lipi-js/router';
import { routes } from './app.routes.js';

/** Providers shared by the browser (main.ts) and the server (main.server.ts). */
export function appProviders(): Provider[] {
  return [provideRouter(routes), provideHttpClient(withHttpTransferCache())];
}

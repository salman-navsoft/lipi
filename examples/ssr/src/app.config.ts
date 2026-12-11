import type { Provider } from '@lipi/core';
import { provideHttpClient, withHttpTransferCache } from '@lipi/http';
import { provideRouter } from '@lipi/router';
import { routes } from './app.routes.js';

/** Providers shared by the browser (main.ts) and the server (main.server.ts). */
export function appProviders(): Provider[] {
  return [provideRouter(routes), provideHttpClient(withHttpTransferCache())];
}

import type { Provider } from '@lipijs/core';
import { provideHttpClient, withHttpTransferCache } from '@lipijs/http';
import { provideRouter } from '@lipijs/router';
import { routes } from './app.routes.js';

/** Providers shared by the browser (main.ts) and the server (main.server.ts). */
export function appProviders(): Provider[] {
  return [provideRouter(routes), provideHttpClient(withHttpTransferCache())];
}

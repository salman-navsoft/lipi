import type { Provider } from '@lipi/core';
import { provideHttpClient, withInterceptors, type HttpInterceptorFn } from '@lipi/http';

/** Tags every request to our API (an example interceptor). */
export const clientHeader: HttpInterceptorFn = (req, next) =>
  req.url.startsWith('/api/')
    ? next(req.clone({ setHeaders: { 'X-Client': 'lipi-example' } }))
    : next(req);

export function appProviders(): Provider[] {
  return [provideHttpClient(withInterceptors([clientHeader]))];
}

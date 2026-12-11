/**
 * Where the application runs, and the server request and response.
 * (Separate modules for PendingTasks and TransferState let bundlers drop
 * what an application doesn't use.)
 */
import { InjectionToken } from '@lipi-js/di';

/** Where the application runs. `@lipi-js/platform-server` provides `'server'`. */
export const PLATFORM = new InjectionToken<'browser' | 'server'>('PLATFORM', {
  providedIn: 'root',
  factory: () => 'browser',
});

/**
 * The URL being rendered on the server: an absolute URL
 * (`https://example.com/users/1?tab=a`, whose origin resolves relative HTTP
 * requests) or just the path and query.
 */
export const REQUEST_URL = new InjectionToken<string>('REQUEST_URL');

/** The HTTP response of a server render. Absent in the browser. */
export interface ServerResponseInit {
  /** Default 200. Set 404 on a not-found page. */
  status: number;
  readonly headers: Record<string, string>;
}

/**
 * Lets components set the server response status and headers. Inject it
 * optionally (it only exists on the server):
 *
 * ```ts
 * const response = inject(RESPONSE_INIT, { optional: true });
 * if (response) response.status = 404;
 * ```
 */
export const RESPONSE_INIT = new InjectionToken<ServerResponseInit>('RESPONSE_INIT');

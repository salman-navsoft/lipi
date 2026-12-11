/**
 * @lipi-js/http — an HTTP client on `fetch`: interceptors, cancellation,
 * timeouts, XSRF protection and signal-based `httpResource()`.
 */
export { FetchBackend, HTTP_FETCH, HttpBackend } from './backend.js';
export {
  HTTP_INTERCEPTORS,
  HttpClient,
  provideHttpClient,
  withInterceptors,
  withHttpTransferCache,
  withNoXsrfProtection,
  withXsrfConfiguration,
  type HttpBodylessMethod,
  type HttpBodyMethod,
  type HttpClientRequestOptions,
  type HttpFeature,
  type HttpHandlerFn,
  type HttpInterceptorFn,
  type XsrfOptions,
} from './client.js';
export { HttpContext, HttpContextToken, HttpHeaders, HttpParams } from './headers.js';
export { HTTP_TRANSFER_CACHE, type HttpTransferCacheOptions } from './transfer-cache.js';
export {
  HttpErrorResponse,
  HttpRequest,
  HttpResponse,
  type HttpRequestInit,
  type HttpRequestOptions,
  type HttpResponseType,
} from './request.js';
export {
  httpResource,
  type HttpResourceOptions,
  type HttpResourceRef,
  type HttpResourceRequest,
} from './resource.js';

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

/**
 * @lipijs/ssr — serving server-rendered LIPI applications: a Vite plugin for
 * development (`lipiSsr()`) and a Node request handler for production
 * (`createRequestHandler()`). Rendering itself is `renderApplication()` from
 * @lipijs/platform-server.
 */
export { createRequestHandler, type RenderFn, type RequestHandlerOptions } from './handler.js';
export { lipiSsr, type LipiSsrOptions } from './vite.js';

/** Version of this package. All @lipijs/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

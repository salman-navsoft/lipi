/**
 * @lipijs/hydration — reuse server-rendered DOM in the browser.
 *
 * ```ts
 * bootstrapApplication(App, { providers: [provideClientHydration(), provideRouter(routes)] });
 * ```
 *
 * When the page was rendered by `@lipijs/platform-server`, the application
 * claims the existing nodes (attaching bindings and listeners) instead of
 * creating new ones. Without server-rendered content it renders normally.
 * See ADR-030 and the README for how matching works and its limits.
 */
import type { Provider } from '@lipijs/core';
import { CLIENT_HYDRATION } from '@lipijs/runtime';
import { clientHydration } from './session.js';

/** Turns on hydration of server-rendered pages. */
export function provideClientHydration(): Provider[] {
  return [{ provide: CLIENT_HYDRATION, useValue: clientHydration }];
}

/** Version of this package. All @lipijs/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

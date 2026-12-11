/**
 * @lipi-js/router — client-side routing: route matching, `<router-outlet>`,
 * `routerLink`, guards, resolvers, lazy loading and history integration.
 */
export {
  type CanActivateChildFn,
  type CanActivateFn,
  type CanDeactivateFn,
  type CanMatchFn,
  type Data,
  type GuardResult,
  type LoadChildren,
  type LoadComponent,
  type MaybeAsync,
  type ResolveFn,
  type Route,
  type Routes,
} from './config.js';
export { type QueryParamsHandling, type UrlCreationOptions } from './commands.js';
export {
  GuardsCheckEnd,
  GuardsCheckStart,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  ResolveEnd,
  ResolveStart,
  RouterEvents,
  RoutesRecognized,
  type NavigationCancellationCode,
  type NavigationTrigger,
  type RouterEvent,
  type RouterEventSubscription,
} from './events.js';
export { BrowserHistory, HashHistory, MemoryHistory, RouterHistory } from './history.js';
export {
  provideRouter,
  Router,
  ROUTES,
  type NavigationBehaviorOptions,
  type NavigationExtras,
  type RouterOptions,
} from './router.js';
export { ActivatedRoute, ActivatedRouteSnapshot, RouterStateSnapshot } from './state.js';
export { UrlTree, type IsActiveMatchOptions, type Params, type QueryParams } from './url.js';
export {
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
  type RouterLinkActiveOptions,
} from './directives.js';

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

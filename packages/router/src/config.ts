/**
 * Route configuration: types and validation.
 */
import type { Provider, Type } from '@lipi-js/core';
import type { ActivatedRouteSnapshot, RouterStateSnapshot } from './state.js';
import type { UrlTree } from './url.js';

/** Static and resolved route data. */
export type Data = Readonly<Record<string, unknown>>;
/** A value, or a promise of it. */
export type MaybeAsync<T> = T | Promise<T>;
/** `true` continues, `false` cancels the navigation, a UrlTree redirects to it. */
export type GuardResult = boolean | UrlTree;

/** Runs in the route's injection context (`inject()` works). */
export type CanActivateFn = (
  route: ActivatedRouteSnapshot,
  state: RouterStateSnapshot,
) => MaybeAsync<GuardResult>;
/** Declared on a parent route; runs before any of its descendants is activated. */
export type CanActivateChildFn = (
  childRoute: ActivatedRouteSnapshot,
  state: RouterStateSnapshot,
) => MaybeAsync<GuardResult>;
/** Runs before the route's component is removed. `component` is null for componentless routes. */
export type CanDeactivateFn<T> = (
  component: T | null,
  currentRoute: ActivatedRouteSnapshot,
  currentState: RouterStateSnapshot,
  nextState: RouterStateSnapshot,
) => MaybeAsync<GuardResult>;
/** Runs while matching; `false` makes the router try the next route. */
export type CanMatchFn = (route: Route, segments: readonly string[]) => MaybeAsync<GuardResult>;
/** Produces a value stored in the route's `data` under the resolver's key. */
export type ResolveFn<T> = (
  route: ActivatedRouteSnapshot,
  state: RouterStateSnapshot,
) => MaybeAsync<T>;

/** Loads a route's component lazily; a module object with a `default` export also works. */
export type LoadComponent = () => MaybeAsync<Type | { readonly default: Type }>;
/**
 * Loads a route's child routes lazily; a module object with a `default` export also works.
 * The result is validated and cached; a failed load is retried by the next navigation.
 */
export type LoadChildren = () => MaybeAsync<Routes | { readonly default: Routes }>;

/** One route of the configuration passed to `provideRouter()`. */
export interface Route {
  /**
   * Segments to match, relative to the parent route: `'users/:id'`, `''`, or
   * `'**'` (matches any remaining URL). Must not start with `/`.
   */
  path: string;
  /** `prefix` (default): the path matches the start of the remaining URL. `full`: all of it. */
  pathMatch?: 'prefix' | 'full';
  component?: Type;
  /** Lazily loaded component, e.g. `() => import('./admin.js').then((m) => m.Admin)`. */
  loadComponent?: LoadComponent;
  children?: Routes;
  /** Lazily loaded child routes. */
  loadChildren?: LoadChildren;
  /**
   * Redirect target, absolute (`/home`) or relative to the parent route
   * (`home`). `:name` segments are replaced by the matched parameters.
   */
  redirectTo?: string;
  data?: Data;
  resolve?: Readonly<Record<string, ResolveFn<unknown>>>;
  canActivate?: readonly CanActivateFn[];
  canActivateChild?: readonly CanActivateChildFn[];
  canDeactivate?: readonly CanDeactivateFn<never>[];
  canMatch?: readonly CanMatchFn[];
  /**
   * Services for this route and its descendants, in an environment injector
   * created the first time the route is matched and kept until the
   * application is destroyed.
   */
  providers?: readonly Provider[];
}

/** The route configuration: a list of `Route`s, tried in order. */
export type Routes = readonly Route[];

function fail(path: string, message: string): never {
  throw new Error(`LIPI-RT001: Invalid route '${path === '' ? '(empty path)' : path}': ${message}`);
}

const GUARD_KEYS = ['canActivate', 'canActivateChild', 'canDeactivate', 'canMatch'] as const;

/** Throws LIPI-RT001 describing the first configuration error. */
export function validateRoutes(routes: unknown, parentPath = ''): asserts routes is Routes {
  if (!Array.isArray(routes)) {
    throw new Error(`LIPI-RT001: Routes must be an array (under '${parentPath || '/'}').`);
  }
  for (const raw of routes as unknown[]) {
    if (typeof raw !== 'object' || raw === null) fail(parentPath, 'a route must be an object.');
    const route = raw as Route;
    if (typeof route.path !== 'string') fail(parentPath, `every route needs a string 'path'.`);
    const full = parentPath === '' ? route.path : `${parentPath}/${route.path}`;
    if (route.path.startsWith('/')) fail(full, `'path' must not start with '/'.`);
    const parts = route.path === '' ? [] : route.path.split('/');
    if (parts.some((p) => p === '')) fail(full, `'path' contains an empty segment.`);
    if (parts.some((p) => p === ':')) fail(full, `a ':' parameter needs a name.`);
    if (route.path !== '**' && parts.includes('**'))
      fail(full, `'**' must be the whole path of a wildcard route.`);
    const pathMatch: unknown = route.pathMatch;
    if (pathMatch !== undefined && pathMatch !== 'prefix' && pathMatch !== 'full')
      fail(full, `'pathMatch' must be 'prefix' or 'full'.`);

    const has = (key: keyof Route): boolean => route[key] !== undefined;
    if (has('redirectTo')) {
      if (typeof route.redirectTo !== 'string') fail(full, `'redirectTo' must be a string.`);
      for (const key of [
        'component',
        'loadComponent',
        'children',
        'loadChildren',
        'resolve',
      ] as const)
        if (has(key)) fail(full, `'redirectTo' can't be combined with '${key}'.`);
      if (route.path === '' && route.pathMatch === undefined)
        fail(
          full,
          `a redirect from an empty path needs 'pathMatch'. It defaults to 'prefix', which matches every URL; you probably want pathMatch: 'full'.`,
        );
    } else if (
      !has('component') &&
      !has('loadComponent') &&
      !has('children') &&
      !has('loadChildren')
    ) {
      fail(
        full,
        `it needs 'component', 'loadComponent', 'children', 'loadChildren' or 'redirectTo'.`,
      );
    }
    if (has('component') && has('loadComponent'))
      fail(full, `use either 'component' or 'loadComponent', not both.`);
    if (has('children') && has('loadChildren'))
      fail(full, `use either 'children' or 'loadChildren', not both.`);
    if (route.path === '**' && (has('children') || has('loadChildren')))
      fail(full, `a '**' route can't have children.`);
    for (const key of ['component'] as const)
      if (has(key) && typeof route[key] !== 'function') fail(full, `'${key}' must be a class.`);
    for (const key of ['loadComponent', 'loadChildren'] as const)
      if (has(key) && typeof route[key] !== 'function') fail(full, `'${key}' must be a function.`);
    for (const key of GUARD_KEYS) {
      const guards = route[key];
      if (
        guards !== undefined &&
        (!Array.isArray(guards) || guards.some((g) => typeof g !== 'function'))
      )
        fail(full, `'${key}' must be an array of functions.`);
    }
    if (route.resolve !== undefined) {
      if (
        typeof route.resolve !== 'object' ||
        Object.values(route.resolve).some((r) => typeof r !== 'function')
      )
        fail(full, `'resolve' must map keys to functions.`);
    }
    if (route.providers !== undefined && !Array.isArray(route.providers))
      fail(full, `'providers' must be an array.`);
    if (route.children !== undefined) validateRoutes(route.children, full);
  }
}

/** Whether a route renders a component (directly or lazily). */
export function hasComponent(route: Route | null): boolean {
  return route !== null && (route.component !== undefined || route.loadComponent !== undefined);
}

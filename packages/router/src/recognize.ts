/**
 * Matching a URL against the route configuration. Routes are tried in
 * order, depth first; a route whose children can't match the rest of the URL
 * is skipped (backtracking).
 */
import type { Injector } from '@lipi-js/core';
import type { GuardResult, Route, Routes } from './config.js';
import { parseUrl, UrlTree, type Params } from './url.js';

export interface MatchedRoute {
  readonly route: Route;
  /** Segments this route consumed. */
  readonly segments: readonly string[];
  /** This route's own parameters. */
  readonly params: Params;
  /** The injector for this route's guards and resolvers. */
  readonly injector: Injector;
}

export type MatchOutcome =
  | { readonly kind: 'match'; readonly chain: readonly MatchedRoute[] }
  /** A `redirectTo` route matched: recognize this URL instead. */
  | { readonly kind: 'redirect'; readonly tree: UrlTree }
  /** A `canMatch` guard returned a UrlTree: navigate there instead. */
  | { readonly kind: 'guard-redirect'; readonly tree: UrlTree }
  | { readonly kind: 'none' };

export interface MatchHooks {
  /** The injector for `route`, given its parent's (creates route injectors for `providers`). */
  injectorFor(route: Route, parent: Injector): Injector;
  loadChildren(route: Route, injector: Injector): Promise<Routes>;
  canMatch(route: Route, segments: readonly string[], injector: Injector): Promise<GuardResult>;
}

interface PathMatch {
  readonly consumed: readonly string[];
  readonly params: Params;
}

/** Matches `route.path` against the start of `segments`. */
export function matchPath(route: Route, segments: readonly string[]): PathMatch | null {
  if (route.path === '**') return { consumed: segments, params: {} };
  const parts = route.path === '' ? [] : route.path.split('/');
  if (parts.length > segments.length) return null;
  if (route.pathMatch === 'full' && parts.length !== segments.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] as string;
    const segment = segments[i] as string;
    if (part.startsWith(':')) params[part.slice(1)] = segment;
    else if (part !== segment) return null;
  }
  return { consumed: segments.slice(0, parts.length), params };
}

/** Builds the URL a `redirectTo` route points to. */
export function applyRedirect(
  route: Route,
  params: Params,
  consumedBefore: readonly string[],
  rest: readonly string[],
  original: UrlTree,
): UrlTree {
  const target = route.redirectTo as string;
  const parsed = parseUrl(target);
  const segments = parsed.segments.map((segment) => {
    if (!segment.startsWith(':')) return segment;
    const value = params[segment.slice(1)];
    if (value === undefined) {
      throw new Error(
        `LIPI-RT003: Can't redirect to '${target}': the route '${route.path}' has no parameter '${segment}'.`,
      );
    }
    return value;
  });
  const absolute = target.startsWith('/');
  const hasQuery = target.includes('?');
  const hasFragment = target.includes('#');
  return new UrlTree(
    absolute ? [...segments, ...rest] : [...consumedBefore, ...segments, ...rest],
    hasQuery ? parsed.queryParams : original.queryParams,
    hasFragment ? parsed.fragment : original.fragment,
  );
}

/** Finds the chain of routes matching `segments`. */
export async function matchRoutes(
  routes: Routes,
  segments: readonly string[],
  consumedBefore: readonly string[],
  parentInjector: Injector,
  url: UrlTree,
  hooks: MatchHooks,
): Promise<MatchOutcome> {
  for (const route of routes) {
    const m = matchPath(route, segments);
    if (m === null) continue;
    const injector = hooks.injectorFor(route, parentInjector);
    if (route.canMatch !== undefined && route.canMatch.length > 0) {
      const result = await hooks.canMatch(route, segments, injector);
      if (result instanceof UrlTree) return { kind: 'guard-redirect', tree: result };
      if (!result) continue;
    }
    const rest = segments.slice(m.consumed.length);
    if (route.redirectTo !== undefined) {
      return {
        kind: 'redirect',
        tree: applyRedirect(route, m.params, consumedBefore, rest, url),
      };
    }
    const self: MatchedRoute = { route, segments: m.consumed, params: m.params, injector };
    const children =
      route.children ??
      (route.loadChildren !== undefined ? await hooks.loadChildren(route, injector) : null);
    if (children !== null) {
      const sub = await matchRoutes(
        children,
        rest,
        [...consumedBefore, ...m.consumed],
        injector,
        url,
        hooks,
      );
      if (sub.kind === 'match') return { kind: 'match', chain: [self, ...sub.chain] };
      if (sub.kind !== 'none') return sub;
      // A parent with nothing left to match is active without a child.
      if (rest.length === 0) return { kind: 'match', chain: [self] };
      continue;
    }
    if (rest.length > 0) continue;
    return { kind: 'match', chain: [self] };
  }
  return { kind: 'none' };
}

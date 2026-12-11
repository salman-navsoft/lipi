/**
 * Router state. Without named outlets, the state is a chain: the root route,
 * then one route per matched level.
 */
import {
  signal,
  untracked,
  type Injector,
  type Signal,
  type Type,
  type WritableSignal,
} from '@lipi-js/core';
import type { Data, Route } from './config.js';
import {
  arrayEqual,
  queryParamsEqual,
  shallowEqual,
  type Params,
  type QueryParams,
} from './url.js';

/** One matched route at one point in time (immutable once a navigation commits). */
export class ActivatedRouteSnapshot {
  /** Path segments this route consumed (empty for `''` routes). */
  readonly url: readonly string[];
  /** Own parameters plus inherited ones (see `paramsInheritance`). */
  readonly params: Params;
  readonly queryParams: QueryParams;
  readonly fragment: string | null;
  /** Null for the root route. */
  readonly routeConfig: Route | null;
  readonly parent: ActivatedRouteSnapshot | null;
  /** Static `data` plus resolved values (inherited like params). Final after resolvers ran. */
  data: Data = {};
  /** The component to render, once loaded. Null for componentless routes. */
  component: Type | null;
  firstChild: ActivatedRouteSnapshot | null = null;
  /** @internal Values produced by this route's own resolvers. */
  resolved: Data = {};
  /** @internal The environment injector guards and resolvers of this route run in. */
  injector: Injector | null = null;

  constructor(init: {
    url: readonly string[];
    params: Params;
    queryParams: QueryParams;
    fragment: string | null;
    routeConfig: Route | null;
    parent: ActivatedRouteSnapshot | null;
    component: Type | null;
  }) {
    this.url = init.url;
    this.params = init.params;
    this.queryParams = init.queryParams;
    this.fragment = init.fragment;
    this.routeConfig = init.routeConfig;
    this.parent = init.parent;
    this.component = init.component;
  }

  /** Routes from the root to this one. */
  get pathFromRoot(): ActivatedRouteSnapshot[] {
    const path: ActivatedRouteSnapshot[] = [this];
    for (let r = this.parent; r !== null; r = r.parent) path.unshift(r);
    return path;
  }
}

/** The whole state of one navigation. */
export class RouterStateSnapshot {
  /** The URL after redirects. */
  readonly url: string;
  readonly root: ActivatedRouteSnapshot;

  constructor(url: string, root: ActivatedRouteSnapshot) {
    this.url = url;
    this.root = root;
  }

  /** The deepest activated route. */
  get leaf(): ActivatedRouteSnapshot {
    let r = this.root;
    while (r.firstChild !== null) r = r.firstChild;
    return r;
  }
}

interface RouteWriters {
  params: WritableSignal<Params>;
  queryParams: WritableSignal<QueryParams>;
  fragment: WritableSignal<string | null>;
  data: WritableSignal<Data>;
  url: WritableSignal<readonly string[]>;
  firstChild: WritableSignal<ActivatedRoute | null>;
  snapshot: ActivatedRouteSnapshot;
}

const writers = new WeakMap<ActivatedRoute, RouteWriters>();

function writersOf(route: ActivatedRoute): RouteWriters {
  const w = writers.get(route);
  if (w === undefined)
    throw new Error(
      'LIPI-RT002: This ActivatedRoute was not created by the LIPI router. Get it with inject(ActivatedRoute) instead of constructing it.',
    );
  return w;
}

/**
 * The live state of a route, as signals. When a navigation keeps the same
 * route (same configuration at the same level), the instance and its
 * component are reused and only the signals change, so components react to
 * `params()` changes without being recreated.
 *
 * Inject it in a routed component: `route = inject(ActivatedRoute)`.
 */
export class ActivatedRoute {
  readonly params: Signal<Params>;
  readonly queryParams: Signal<QueryParams>;
  readonly fragment: Signal<string | null>;
  readonly data: Signal<Data>;
  /** Path segments this route consumed. */
  readonly url: Signal<readonly string[]>;
  /** The activated child route, or null. */
  readonly firstChild: Signal<ActivatedRoute | null>;
  readonly parent: ActivatedRoute | null;
  readonly routeConfig: Route | null;

  constructor(snapshot: ActivatedRouteSnapshot, parent: ActivatedRoute | null) {
    const w: RouteWriters = {
      params: signal(snapshot.params, { equal: shallowEqual }),
      queryParams: signal(snapshot.queryParams, { equal: queryParamsEqual }),
      fragment: signal(snapshot.fragment),
      data: signal(snapshot.data, { equal: shallowEqual }),
      url: signal(snapshot.url, { equal: arrayEqual }),
      firstChild: signal<ActivatedRoute | null>(null),
      snapshot,
    };
    writers.set(this, w);
    this.params = w.params.asReadonly();
    this.queryParams = w.queryParams.asReadonly();
    this.fragment = w.fragment.asReadonly();
    this.data = w.data.asReadonly();
    this.url = w.url.asReadonly();
    this.firstChild = w.firstChild.asReadonly();
    this.parent = parent;
    this.routeConfig = snapshot.routeConfig;
  }

  /** The state of the last completed navigation (not tracked). */
  get snapshot(): ActivatedRouteSnapshot {
    return writersOf(this).snapshot;
  }

  /** The routed component's class (null for the root and componentless routes). */
  get component(): Type | null {
    return this.snapshot.component;
  }

  /** Routes from the root to this one. */
  get pathFromRoot(): ActivatedRoute[] {
    const path: ActivatedRoute[] = [this];
    for (let r = this.parent; r !== null; r = r.parent) path.unshift(r);
    return path;
  }
}

/** @internal Moves a live route to a new snapshot. Call inside a batch. */
export function updateActivatedRoute(
  route: ActivatedRoute,
  snapshot: ActivatedRouteSnapshot,
  firstChild: ActivatedRoute | null,
): void {
  const w = writersOf(route);
  w.snapshot = snapshot;
  w.params.set(snapshot.params);
  w.queryParams.set(snapshot.queryParams);
  w.fragment.set(snapshot.fragment);
  w.data.set(snapshot.data);
  w.url.set(snapshot.url);
  if (untracked(w.firstChild) !== firstChild) w.firstChild.set(firstChild);
}

/**
 * The Router service: navigation pipeline, history integration and state.
 */
import {
  batch,
  createEnvironmentInjector,
  inject,
  InjectionToken,
  Injector,
  PendingTasks,
  REQUEST_URL,
  RESPONSE_INIT,
  runInInjectionContext,
  signal,
  untracked,
  type OnDestroy,
  type Provider,
  type Signal,
  type Type,
} from '@lipi-js/core';
import { getComponentDef } from '@lipi-js/core/internal';
import { createUrlTree, type UrlCreationOptions } from './commands.js';
import {
  hasComponent,
  validateRoutes,
  type Data,
  type GuardResult,
  type Route,
  type Routes,
} from './config.js';
import {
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
} from './events.js';
import { BrowserHistory, HashHistory, MemoryHistory, type RouterHistory } from './history.js';
import { matchRoutes, type MatchedRoute, type MatchHooks } from './recognize.js';
import {
  ActivatedRoute,
  ActivatedRouteSnapshot,
  RouterStateSnapshot,
  updateActivatedRoute,
} from './state.js';
import {
  containsTree,
  EXACT_MATCH,
  parseUrl,
  serializeUrl,
  shallowEqual,
  SUBSET_MATCH,
  UrlTree,
  type IsActiveMatchOptions,
  type Params,
} from './url.js';

/** The application's route configuration. */
export const ROUTES = new InjectionToken<Routes>('ROUTES');

/** Options for `provideRouter()`. */
export interface RouterOptions {
  /**
   * Where URLs live: `'path'` (default, History API with real paths),
   * `'hash'` (`#/users`), or a {@link RouterHistory} instance such as
   * `new MemoryHistory('/start')` for tests.
   */
  readonly history?: 'path' | 'hash' | RouterHistory;
  /**
   * `emptyOnly` (default): a route inherits its parent's params and data
   * when its own path is empty or the parent has no component. `always`:
   * every route inherits them.
   */
  readonly paramsInheritance?: 'emptyOnly' | 'always';
}

const ROUTER_OPTIONS = new InjectionToken<RouterOptions>('ROUTER_OPTIONS');

/**
 * Providers for routing:
 *
 * ```ts
 * bootstrapApplication(App, { providers: [provideRouter(routes)] });
 * ```
 *
 * The routes are validated immediately (LIPI-RT001).
 */
export function provideRouter(routes: Routes, options: RouterOptions = {}): Provider[] {
  validateRoutes(routes);
  return [
    { provide: ROUTES, useValue: routes },
    { provide: ROUTER_OPTIONS, useValue: options },
    Router,
    { provide: ActivatedRoute, useFactory: () => inject(Router).root },
  ];
}

/** Options for `Router.navigateByUrl()` and `Router.navigate()`. */
export interface NavigationBehaviorOptions {
  /** Replace the current history entry instead of adding one. */
  readonly replaceUrl?: boolean;
  /** Stored with the history entry (`history.state`). */
  readonly state?: unknown;
}

/** Options for `Router.navigate()`: URL creation options plus navigation behavior options. */
export interface NavigationExtras extends UrlCreationOptions, NavigationBehaviorOptions {}

interface Navigation {
  readonly id: number;
  readonly tree: UrlTree;
  readonly url: string;
  readonly trigger: NavigationTrigger;
  readonly replaceUrl: boolean;
  readonly state: unknown;
  /** The browser already shows `url` (back/forward, initial navigation). */
  readonly urlShown: boolean;
  readonly resolve: (value: boolean) => void;
  readonly reject: (error: unknown) => void;
  /** True once the caller's promise was resolved or rejected. */
  settled: boolean;
}

/** Thrown internally to stop a navigation that is no longer current. */
const STALE = new Error('stale navigation');
const MAX_REDIRECTS = 32;

/** Routed component instances, registered by RouterOutlet (for canDeactivate). */
const routedComponents = new WeakMap<ActivatedRoute, object>();

/** @internal Used by RouterOutlet. */
export function setRoutedComponent(route: ActivatedRoute, instance: object | null): void {
  if (instance === null) routedComponents.delete(route);
  else routedComponents.set(route, instance);
}

function unwrapDefault<T>(value: T | { readonly default: T }): T {
  return typeof value === 'object' && value !== null && 'default' in value ? value.default : value;
}

function describeValue(value: unknown): string {
  if (value === undefined) return 'undefined (does the guard return a value on every path?)';
  if (value === null) return 'null';
  if (typeof value === 'string') return `the string '${value}'`;
  if (typeof value === 'object') {
    const name = (Object.getPrototypeOf(value) as { constructor?: { name?: string } } | null)
      ?.constructor?.name;
    return `an object${name !== undefined && name !== 'Object' ? ` (${name})` : ''}`;
  }
  if (typeof value === 'function') return 'a function (did you mean to call it?)';
  if (typeof value === 'number' || typeof value === 'bigint') return `the number ${value}`;
  return `a ${typeof value}`;
}

function checkGuardResult(result: unknown, kind: string, path: string | undefined): GuardResult {
  if (typeof result === 'boolean' || result instanceof UrlTree) return result;
  throw new Error(
    `LIPI-RT005: A ${kind} guard of route '${path ?? ''}' returned ${describeValue(result)}; guards must return true, false or a UrlTree (or a Promise of one).`,
  );
}

/**
 * Navigates between routes. Provided by {@link provideRouter}; inject it
 * with `inject(Router)`.
 */
export class Router implements OnDestroy {
  /** Navigation events (see the event classes). */
  readonly events = new RouterEvents();
  /** The root of the live route tree. */
  readonly root: ActivatedRoute;

  private readonly config: Routes;
  private readonly options: RouterOptions;
  private readonly history: RouterHistory;
  private readonly injector = inject(Injector);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly response = inject(RESPONSE_INIT, { optional: true });
  /** Path, query and hash of the server request URL (it may be absolute). */
  private readonly requestUrl = appPath(inject(REQUEST_URL, { optional: true }));
  /** Ends the pending task of the running navigation (server rendering waits for it). */
  private taskDone: (() => void) | null = null;
  private readonly routeInjectors = new Map<Route, Injector>();
  private readonly loadedComponents = new WeakMap<Route, Promise<Type>>();
  private readonly loadedChildren = new WeakMap<Route, Promise<Routes>>();
  private readonly stopListening: () => void;

  private readonly currentTree = signal(new UrlTree());
  private readonly urlSignal = signal('/');
  private readonly navigatedSignal = signal(false);
  private readonly navigatingSignal = signal(false);
  private state: RouterStateSnapshot;
  /** Live routes below the root, one per level. */
  private liveChain: ActivatedRoute[] = [];
  private active: Navigation | null = null;
  private lastId = 0;
  private started = false;
  private destroyed = false;

  /** The current URL (after redirects), e.g. `/users/42?tab=info`. */
  readonly url: Signal<string> = this.urlSignal.asReadonly();
  /** True once a navigation has completed. */
  readonly navigated: Signal<boolean> = this.navigatedSignal.asReadonly();
  /** True while a navigation is running (e.g. for a loading indicator). */
  readonly navigating: Signal<boolean> = this.navigatingSignal.asReadonly();

  constructor() {
    const routes = inject(ROUTES);
    validateRoutes(routes);
    this.config = routes;
    this.options = inject(ROUTER_OPTIONS, { optional: true }) ?? {};
    const history = this.options.history ?? 'path';
    // On the server, the URL being rendered (path and hash modes alike).
    const requestUrl = this.requestUrl;
    this.history =
      typeof history !== 'string'
        ? history
        : requestUrl !== null
          ? new MemoryHistory(requestUrl)
          : history === 'path'
            ? new BrowserHistory()
            : new HashHistory();
    const rootSnapshot = new ActivatedRouteSnapshot({
      url: [],
      params: {},
      queryParams: {},
      fragment: null,
      routeConfig: null,
      parent: null,
      component: null,
    });
    rootSnapshot.injector = this.injector;
    this.state = new RouterStateSnapshot('/', rootSnapshot);
    this.root = new ActivatedRoute(rootSnapshot, null);
    this.stopListening = this.history.listen((path, state) => {
      void this.schedule(parseUrl(path), {
        trigger: 'popstate',
        replaceUrl: true,
        state,
        urlShown: true,
      }).catch(reportError);
    });
  }

  /** The state of the last completed navigation. */
  get routerState(): RouterStateSnapshot {
    return this.state;
  }

  /** The route configuration. */
  get routes(): Routes {
    return this.config;
  }

  /**
   * Navigates to the URL currently shown by the history (once). The first
   * RouterOutlet calls this; call it yourself if the app has no outlet.
   */
  initialNavigation(): void {
    if (this.started || this.destroyed) return;
    void this.schedule(parseUrl(this.history.path()), {
      trigger: 'imperative',
      replaceUrl: true,
      state: this.history.state(),
      urlShown: true,
    }).catch(reportError);
  }

  parseUrl(url: string): UrlTree {
    return parseUrl(url);
  }

  serializeUrl(tree: UrlTree): string {
    return serializeUrl(tree);
  }

  /** The `href` for a link to `tree` (includes the base path or `#`). */
  externalUrl(tree: UrlTree): string {
    return this.history.href(serializeUrl(tree));
  }

  /** Creates a UrlTree from commands; reactive (tracks the current URL for `queryParamsHandling`). */
  createUrlTree(commands: readonly unknown[], extras: UrlCreationOptions = {}): UrlTree {
    return createUrlTree(this.currentTree(), commands, extras);
  }

  /**
   * Navigates to `url`. Resolves to true when the navigation completed,
   * false when it was cancelled (guard, superseded); rejects on errors.
   * Navigating to the current URL does nothing (resolves true).
   */
  navigateByUrl(url: string | UrlTree, extras: NavigationBehaviorOptions = {}): Promise<boolean> {
    if (this.destroyed) return Promise.resolve(false);
    const tree = typeof url === 'string' ? parseUrl(url) : url;
    if (
      this.active === null &&
      this.started &&
      serializeUrl(tree) === serializeUrl(untracked(this.currentTree))
    ) {
      return Promise.resolve(true);
    }
    return this.schedule(tree, {
      trigger: 'imperative',
      replaceUrl: extras.replaceUrl ?? false,
      state: extras.state,
      urlShown: false,
    });
  }

  /** Navigates using commands; see {@link createUrlTree}. */
  navigate(commands: readonly unknown[], extras: NavigationExtras = {}): Promise<boolean> {
    return this.navigateByUrl(
      untracked(() => this.createUrlTree(commands, extras)),
      extras,
    );
  }

  /**
   * Whether `url` is active (reactive: tracks the current URL). `true` means
   * exact path and query; `false` means the path starts with `url`'s path
   * and the query contains `url`'s query parameters.
   */
  isActive(url: string | UrlTree, match: boolean | IsActiveMatchOptions): boolean {
    const tree = typeof url === 'string' ? parseUrl(url) : url;
    const options = match === true ? EXACT_MATCH : match === false ? SUBSET_MATCH : match;
    return containsTree(this.currentTree(), tree, options);
  }

  ngOnDestroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopListening();
    const nav = this.active;
    if (nav !== null) this.cancel(nav, 'destroyed', 'The router was destroyed.');
    const injectors = [...this.routeInjectors.values()].reverse();
    this.routeInjectors.clear();
    for (const injector of injectors) injector.destroy();
  }

  // -------------------------------------------------------------------------
  // Navigation pipeline
  // -------------------------------------------------------------------------

  private schedule(
    tree: UrlTree,
    options: {
      trigger: NavigationTrigger;
      replaceUrl: boolean;
      state: unknown;
      urlShown: boolean;
    },
  ): Promise<boolean> {
    if (this.destroyed) return Promise.resolve(false);
    this.started = true;
    const previous = this.active;
    if (previous !== null) this.cancel(previous, 'superseded', 'Another navigation started.');
    let resolve!: (value: boolean) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<boolean>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const nav: Navigation = {
      id: ++this.lastId,
      tree,
      url: serializeUrl(tree),
      ...options,
      resolve: (value) => {
        nav.settled = true;
        resolve(value);
      },
      reject: (error) => {
        nav.settled = true;
        reject(error);
      },
      settled: false,
    };
    this.active = nav;
    this.navigatingSignal.set(true);
    this.taskDone ??= this.pendingTasks.add();
    this.events.emit(new NavigationStart(nav.id, nav.url, nav.trigger));
    void this.run(nav);
    return promise;
  }

  private finish(nav: Navigation): void {
    if (this.active === nav) {
      this.active = null;
      this.navigatingSignal.set(false);
      const done = this.taskDone;
      this.taskDone = null;
      // After the activation that follows in the same turn.
      if (done !== null) queueMicrotask(done);
    }
  }

  private cancel(nav: Navigation, code: NavigationCancellationCode, reason: string): void {
    this.finish(nav);
    this.events.emit(new NavigationCancel(nav.id, nav.url, code, reason));
    if (code === 'guard') this.restoreUrl(nav);
    nav.resolve(false);
  }

  /** After a cancelled back/forward navigation, show the current URL again. */
  private restoreUrl(nav: Navigation): void {
    if (nav.trigger === 'popstate' && !this.destroyed && this.started) {
      this.history.replace(serializeUrl(untracked(this.currentTree)), null);
    }
  }

  /** Throws STALE when `nav` is no longer the current navigation. */
  private check(nav: Navigation): void {
    if (this.active !== nav) throw STALE;
  }

  private async run(nav: Navigation): Promise<void> {
    try {
      // 1. Recognize, following redirectTo routes.
      let target = nav.tree;
      let outcome = await this.recognize(target);
      this.check(nav);
      for (let redirects = 0; outcome.kind === 'redirect'; redirects++) {
        if (redirects >= MAX_REDIRECTS) {
          throw new Error(
            `LIPI-RT006: More than ${MAX_REDIRECTS} redirects while navigating to '${nav.url}' (last: '${serializeUrl(outcome.tree)}'). Check the redirectTo routes for a loop.`,
          );
        }
        target = outcome.tree;
        outcome = await this.recognize(target);
        this.check(nav);
      }
      if (outcome.kind === 'guard-redirect') {
        this.redirect(nav, outcome.tree);
        return;
      }
      if (outcome.kind === 'none') {
        throw new Error(
          `LIPI-RT007: No route matches the URL '${serializeUrl(target)}'. Add a '**' route to show a "not found" page.`,
        );
      }
      const urlAfterRedirects = serializeUrl(target);
      const future = this.buildState(outcome.chain, target, urlAfterRedirects);
      const futureChain = chainOf(future.root);
      this.events.emit(new RoutesRecognized(nav.id, nav.url, urlAfterRedirects, future));

      // 2. Which routes are kept, which change.
      const currentChain = chainOf(this.state.root);
      let reused = 0;
      while (
        reused < currentChain.length &&
        reused < futureChain.length &&
        currentChain[reused]?.routeConfig === futureChain[reused]?.routeConfig
      ) {
        reused++;
      }
      const deactivating = currentChain.slice(reused);
      // Activating: new routes, and kept routes whose params changed.
      const activating = futureChain.filter(
        (snap, i) =>
          i >= reused ||
          !shallowEqual(snap.params, (currentChain[i] as ActivatedRouteSnapshot).params),
      );
      for (let i = 0; i < reused; i++) {
        const snap = futureChain[i] as ActivatedRouteSnapshot;
        if (!activating.includes(snap))
          snap.resolved = (currentChain[i] as ActivatedRouteSnapshot).resolved;
      }
      for (const snap of futureChain) snap.data = this.dataFor(snap);

      // 3. Guards.
      this.events.emit(new GuardsCheckStart(nav.id, nav.url, urlAfterRedirects, future));
      // canDeactivate: routes that go away, and kept routes whose params
      // change (their guards and resolvers run again), deepest first.
      const leaving = [
        ...currentChain
          .slice(0, reused)
          .filter((_, i) => activating.includes(futureChain[i] as ActivatedRouteSnapshot)),
        ...deactivating,
      ];
      for (const snap of leaving.reverse()) {
        const live = this.liveChain[currentChain.indexOf(snap)] ?? null;
        const component = live === null ? null : (routedComponents.get(live) ?? null);
        for (const guard of snap.routeConfig?.canDeactivate ?? []) {
          const result = await this.runIn(snap, () =>
            guard(component as never, snap, this.state, future),
          );
          this.check(nav);
          if (
            this.stopOnGuard(nav, checkGuardResult(result, 'canDeactivate', snap.routeConfig?.path))
          )
            return;
        }
      }
      for (const snap of activating) {
        for (const ancestor of snap.pathFromRoot.slice(1, -1)) {
          for (const guard of ancestor.routeConfig?.canActivateChild ?? []) {
            const result = await this.runIn(ancestor, () => guard(snap, future));
            this.check(nav);
            if (
              this.stopOnGuard(
                nav,
                checkGuardResult(result, 'canActivateChild', ancestor.routeConfig?.path),
              )
            )
              return;
          }
        }
        for (const guard of snap.routeConfig?.canActivate ?? []) {
          const result = await this.runIn(snap, () => guard(snap, future));
          this.check(nav);
          if (
            this.stopOnGuard(nav, checkGuardResult(result, 'canActivate', snap.routeConfig?.path))
          )
            return;
        }
      }
      this.events.emit(new GuardsCheckEnd(nav.id, nav.url, urlAfterRedirects, future));

      // 4. Resolvers (one route at a time, top-down; a route's resolvers in parallel).
      this.events.emit(new ResolveStart(nav.id, nav.url, urlAfterRedirects, future));
      for (const snap of activating) {
        const entries = Object.entries(snap.routeConfig?.resolve ?? {});
        const values = await Promise.all(
          entries.map(([, resolver]) => this.runIn(snap, () => resolver(snap, future))),
        );
        this.check(nav);
        snap.resolved = Object.fromEntries(entries.map(([key], i) => [key, values[i]]));
      }
      for (const snap of futureChain) snap.data = this.dataFor(snap);
      this.events.emit(new ResolveEnd(nav.id, nav.url, urlAfterRedirects, future));

      // 5. Lazy components.
      await Promise.all(
        futureChain.map(async (snap) => {
          snap.component ??= await this.loadComponent(snap);
        }),
      );
      this.check(nav);

      // 6. Commit.
      if (!nav.urlShown || this.history.path() !== urlAfterRedirects) {
        if (nav.replaceUrl || nav.urlShown) this.history.replace(urlAfterRedirects, nav.state);
        else this.history.push(urlAfterRedirects, nav.state);
      }
      this.finish(nav);
      this.activate(future, futureChain, reused, target, urlAfterRedirects);
      this.reportServerRedirect(urlAfterRedirects);
      this.events.emit(new NavigationEnd(nav.id, nav.url, urlAfterRedirects));
      nav.resolve(true);
    } catch (error) {
      // Superseded, cancelled or redirected navigations were already settled.
      // (An error while activating comes after finish(), but is still reported.)
      if (error === STALE || nav.settled) return;
      this.finish(nav);
      this.events.emit(new NavigationError(nav.id, nav.url, error));
      this.restoreUrl(nav);
      nav.reject(error);
    }
  }

  /** Server rendering: a navigation that ended elsewhere than the request URL is a redirect. */
  private reportServerRedirect(url: string): void {
    const response = this.response;
    if (response === null || this.requestUrl === null || response.status !== 200) return;
    if (serializeUrl(parseUrl(this.requestUrl)) === url) return;
    response.status = 302;
    response.headers['Location'] = this.history.href(url);
  }

  /** Handles a guard result; returns true when the navigation stops. */
  private stopOnGuard(nav: Navigation, result: GuardResult): boolean {
    if (result === true) return false;
    if (result === false) {
      this.cancel(nav, 'guard', 'A guard returned false.');
    } else {
      this.redirect(nav, result);
    }
    return true;
  }

  /** Cancels `nav` and starts a navigation to `tree`; `nav`'s promise follows it. */
  private redirect(nav: Navigation, tree: UrlTree): void {
    this.finish(nav);
    this.events.emit(
      new NavigationCancel(nav.id, nav.url, 'redirect', `Redirecting to '${serializeUrl(tree)}'.`),
    );
    this.schedule(tree, {
      trigger: nav.trigger,
      // The blocked URL is not kept in the history.
      replaceUrl: nav.replaceUrl || nav.urlShown,
      state: nav.state,
      urlShown: false,
    }).then(nav.resolve, nav.reject);
  }

  private recognize(tree: UrlTree): ReturnType<typeof matchRoutes> {
    const hooks: MatchHooks = {
      injectorFor: (route, parent) => this.injectorFor(route, parent),
      loadChildren: (route, injector) => this.loadChildren(route, injector),
      canMatch: async (route, segments, injector) => {
        for (const guard of route.canMatch ?? []) {
          const result = checkGuardResult(
            await runInInjectionContext(injector, () => guard(route, segments)),
            'canMatch',
            route.path,
          );
          if (result !== true) return result;
        }
        return true;
      },
    };
    return matchRoutes(this.config, tree.segments, [], this.injector, tree, hooks);
  }

  private injectorFor(route: Route, parent: Injector): Injector {
    if (route.providers === undefined || route.providers.length === 0) return parent;
    let injector = this.routeInjectors.get(route);
    if (injector === undefined) {
      injector = createEnvironmentInjector(route.providers, parent, {
        name: `route '${route.path}'`,
      });
      this.routeInjectors.set(route, injector);
    }
    return injector;
  }

  private runIn<T>(snap: ActivatedRouteSnapshot, fn: () => T): Promise<Awaited<T>> {
    const injector = snap.injector ?? this.injector;
    return Promise.resolve(runInInjectionContext(injector, fn));
  }

  private loadChildren(route: Route, injector: Injector): Promise<Routes> {
    let pending = this.loadedChildren.get(route);
    if (pending === undefined) {
      const load = route.loadChildren as NonNullable<Route['loadChildren']>;
      pending = Promise.resolve(runInInjectionContext(injector, load)).then((loaded) => {
        const routes = unwrapDefault(loaded);
        validateRoutes(routes, route.path);
        return routes;
      });
      // A failed load is retried by the next navigation.
      pending.catch(() => this.loadedChildren.delete(route));
      this.loadedChildren.set(route, pending);
    }
    return pending;
  }

  private loadComponent(snap: ActivatedRouteSnapshot): Promise<Type | null> {
    const route = snap.routeConfig;
    if (route?.loadComponent === undefined) return Promise.resolve(null);
    let pending = this.loadedComponents.get(route);
    if (pending === undefined) {
      const load = route.loadComponent;
      pending = this.runIn(snap, load).then((loaded) => {
        const type = unwrapDefault(loaded);
        if (typeof type !== 'function' || getComponentDef(type) === null) {
          throw new Error(
            `LIPI-RT008: loadComponent of route '${route.path}' did not resolve to a component class.`,
          );
        }
        return type;
      });
      pending.catch(() => this.loadedComponents.delete(route));
      this.loadedComponents.set(route, pending);
    }
    return pending;
  }

  /** Builds the future state (data is filled in after resolvers). */
  private buildState(
    chain: readonly MatchedRoute[],
    tree: UrlTree,
    url: string,
  ): RouterStateSnapshot {
    const root = new ActivatedRouteSnapshot({
      url: [],
      params: {},
      queryParams: tree.queryParams,
      fragment: tree.fragment,
      routeConfig: null,
      parent: null,
      component: null,
    });
    root.injector = this.injector;
    let parent = root;
    for (const m of chain) {
      const inherited = parent !== root && this.inherits(m.route, parent);
      const params: Params = inherited ? { ...parent.params, ...m.params } : m.params;
      const snap = new ActivatedRouteSnapshot({
        url: m.segments,
        params,
        queryParams: tree.queryParams,
        fragment: tree.fragment,
        routeConfig: m.route,
        parent,
        component: m.route.component ?? null,
      });
      snap.injector = m.injector;
      snap.data = this.dataFor(snap);
      parent.firstChild = snap;
      parent = snap;
    }
    return new RouterStateSnapshot(url, root);
  }

  private inherits(route: Route, parent: ActivatedRouteSnapshot): boolean {
    return (
      this.options.paramsInheritance === 'always' ||
      route.path === '' ||
      !hasComponent(parent.routeConfig)
    );
  }

  private dataFor(snap: ActivatedRouteSnapshot): Data {
    const own = { ...snap.routeConfig?.data, ...snap.resolved };
    const parent = snap.parent;
    if (parent === null || parent.routeConfig === null || snap.routeConfig === null) return own;
    return this.inherits(snap.routeConfig, parent) ? { ...parent.data, ...own } : own;
  }

  /** Applies a recognized, guarded and resolved state to the live routes. */
  private activate(
    future: RouterStateSnapshot,
    futureChain: readonly ActivatedRouteSnapshot[],
    reused: number,
    tree: UrlTree,
    url: string,
  ): void {
    const live: ActivatedRoute[] = [];
    batch(() => {
      this.state = future;
      let parent = this.root;
      for (let i = 0; i < futureChain.length; i++) {
        const snap = futureChain[i] as ActivatedRouteSnapshot;
        const kept = i < reused ? this.liveChain[i] : undefined;
        const route = kept ?? new ActivatedRoute(snap, parent);
        live.push(route);
        parent = route;
      }
      this.liveChain = live;
      // Children first, so an outlet that reacts sees the complete chain.
      for (let i = futureChain.length - 1; i >= 0; i--) {
        updateActivatedRoute(
          live[i] as ActivatedRoute,
          futureChain[i] as ActivatedRouteSnapshot,
          live[i + 1] ?? null,
        );
      }
      updateActivatedRoute(this.root, future.root, live[0] ?? null);
      this.currentTree.set(tree);
      this.urlSignal.set(url);
      this.navigatedSignal.set(true);
    });
  }
}

function appPath(url: string | null): string | null {
  if (url === null || !/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  const parsed = new URL(url);
  return parsed.pathname + parsed.search + parsed.hash;
}

function chainOf(root: ActivatedRouteSnapshot): ActivatedRouteSnapshot[] {
  const chain: ActivatedRouteSnapshot[] = [];
  for (let r = root.firstChild; r !== null; r = r.firstChild) chain.push(r);
  return chain;
}

/** Navigations without a caller (back/forward, initial) report errors to the console. */
function reportError(error: unknown): void {
  console.error(error);
}

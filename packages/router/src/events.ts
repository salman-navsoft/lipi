/**
 * Navigation events, in order: NavigationStart → RoutesRecognized →
 * GuardsCheckStart → GuardsCheckEnd → ResolveStart → ResolveEnd →
 * NavigationEnd. A navigation that stops early ends with NavigationCancel
 * or NavigationError instead of NavigationEnd.
 */
import type { RouterStateSnapshot } from './state.js';

/** What started a navigation. */
export type NavigationTrigger = 'imperative' | 'popstate';

abstract class NavigationEvent {
  /** Increases with every navigation. */
  readonly id: number;
  /** The URL the navigation was started with. */
  readonly url: string;

  constructor(id: number, url: string) {
    this.id = id;
    this.url = url;
  }
}

/** Emitted first, when a navigation starts. */
export class NavigationStart extends NavigationEvent {
  readonly type = 'NavigationStart';
  readonly navigationTrigger: NavigationTrigger;

  constructor(id: number, url: string, navigationTrigger: NavigationTrigger) {
    super(id, url);
    this.navigationTrigger = navigationTrigger;
  }
}

abstract class StateEvent extends NavigationEvent {
  readonly urlAfterRedirects: string;
  readonly state: RouterStateSnapshot;

  constructor(id: number, url: string, urlAfterRedirects: string, state: RouterStateSnapshot) {
    super(id, url);
    this.urlAfterRedirects = urlAfterRedirects;
    this.state = state;
  }
}

/** Emitted when the URL has been matched to routes, after following `redirectTo` routes. */
export class RoutesRecognized extends StateEvent {
  readonly type = 'RoutesRecognized';
}
/** Emitted before the navigation's `canDeactivate`, `canActivateChild` and `canActivate` run. */
export class GuardsCheckStart extends StateEvent {
  readonly type = 'GuardsCheckStart';
}
/** Emitted after every guard of the navigation has passed. */
export class GuardsCheckEnd extends StateEvent {
  readonly type = 'GuardsCheckEnd';
}
/** Emitted after `GuardsCheckEnd`, before the resolvers of the activated routes run. */
export class ResolveStart extends StateEvent {
  readonly type = 'ResolveStart';
}
/** Emitted after every resolver has finished and route data has been updated. */
export class ResolveEnd extends StateEvent {
  readonly type = 'ResolveEnd';
}

/** Emitted last, when a navigation succeeds: after the URL is updated and the routes activated. */
export class NavigationEnd extends NavigationEvent {
  readonly type = 'NavigationEnd';
  readonly urlAfterRedirects: string;

  constructor(id: number, url: string, urlAfterRedirects: string) {
    super(id, url);
    this.urlAfterRedirects = urlAfterRedirects;
  }
}

/**
 * Why a navigation was cancelled:
 * - `superseded`: another navigation started.
 * - `guard`: a guard returned false.
 * - `redirect`: a guard returned a UrlTree; a new navigation follows.
 * - `destroyed`: the router was destroyed.
 */
export type NavigationCancellationCode = 'superseded' | 'guard' | 'redirect' | 'destroyed';

/** Emitted instead of `NavigationEnd` when a navigation is cancelled; `code` says why. */
export class NavigationCancel extends NavigationEvent {
  readonly type = 'NavigationCancel';
  readonly code: NavigationCancellationCode;
  readonly reason: string;

  constructor(id: number, url: string, code: NavigationCancellationCode, reason: string) {
    super(id, url);
    this.code = code;
    this.reason = reason;
  }
}

/**
 * Emitted instead of `NavigationEnd` when a navigation fails with an error.
 * For example: no route matches, or a guard, resolver or lazy load throws.
 * The navigation's promise rejects with `error`.
 */
export class NavigationError extends NavigationEvent {
  readonly type = 'NavigationError';
  readonly error: unknown;

  constructor(id: number, url: string, error: unknown) {
    super(id, url);
    this.error = error;
  }
}

/** Any event emitted on `Router.events` during a navigation. */
export type RouterEvent =
  | NavigationStart
  | RoutesRecognized
  | GuardsCheckStart
  | GuardsCheckEnd
  | ResolveStart
  | ResolveEnd
  | NavigationEnd
  | NavigationCancel
  | NavigationError;

/** A subscription to router events; `unsubscribe()` stops the listener. */
export interface RouterEventSubscription {
  unsubscribe(): void;
}

/** A minimal event stream (no RxJS). */
export class RouterEvents {
  private readonly listeners = new Set<(event: RouterEvent) => void>();

  subscribe(listener: (event: RouterEvent) => void): RouterEventSubscription {
    const entry = (event: RouterEvent): void => {
      listener(event);
    };
    this.listeners.add(entry);
    return {
      unsubscribe: () => {
        this.listeners.delete(entry);
      },
    };
  }

  /** @internal A throwing listener doesn't stop the navigation or other listeners. */
  emit(event: RouterEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }
}

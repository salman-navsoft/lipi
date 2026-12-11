import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Component,
  computed,
  createEnvironmentInjector,
  effect,
  inject,
  InjectionToken,
  type Injector,
} from '@lipi-js/core';
import type { Routes } from './config.js';
import type { RouterEvent } from './events.js';
import { MemoryHistory } from './history.js';
import { provideRouter, Router, setRoutedComponent, type RouterOptions } from './router.js';
import { ActivatedRoute } from './state.js';
import { UrlTree } from './url.js';

@Component({ selector: 'x-a', template: '' })
class A {}
@Component({ selector: 'x-b', template: '' })
class B {}
@Component({ selector: 'x-lazy', template: '' })
class Lazy {}

const injectors: Injector[] = [];
afterEach(() => {
  for (const i of injectors.splice(0)) i.destroy();
});

function setup(routes: Routes, url = '/', options: RouterOptions = {}) {
  const history = new MemoryHistory(url);
  const injector = createEnvironmentInjector(
    [provideRouter(routes, { history, ...options })],
    null,
    {
      isRoot: true,
    },
  );
  injectors.push(injector);
  const router = injector.get(Router);
  const events: RouterEvent[] = [];
  router.events.subscribe((e) => events.push(e));
  const log = () =>
    events.map((e) =>
      e.type === 'NavigationCancel' ? `${e.type}(${e.code}) ${e.url}` : `${e.type} ${e.url}`,
    );
  /** Leaf-to-root list of `path` of the active chain. */
  const active = () => {
    const out: string[] = [];
    for (let r = router.root.firstChild(); r !== null; r = r.firstChild())
      out.push(r.routeConfig?.path ?? '?');
    return out;
  };
  return { router, history, injector, events, log, active };
}

/** A promise you resolve from outside. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('navigation', () => {
  it('starts from the history URL, follows redirects, and emits events in order', async () => {
    const t = setup(
      [
        { path: '', redirectTo: 'home', pathMatch: 'full' },
        { path: 'home', component: A },
      ],
      '/',
    );
    expect(t.router.navigated()).toBe(false);
    t.router.initialNavigation();
    t.router.initialNavigation(); // only once
    expect(t.router.navigating()).toBe(true);
    await vi.waitFor(() => {
      expect(t.router.navigated()).toBe(true);
    });
    expect(t.router.navigating()).toBe(false);
    expect(t.router.url()).toBe('/home');
    expect(t.history.path()).toBe('/home');
    expect(t.history.length).toBe(1); // the initial entry was replaced
    expect(t.active()).toEqual(['home']);
    expect(t.events.map((e) => e.type)).toEqual([
      'NavigationStart',
      'RoutesRecognized',
      'GuardsCheckStart',
      'GuardsCheckEnd',
      'ResolveStart',
      'ResolveEnd',
      'NavigationEnd',
    ]);
    expect(t.events.at(-1)).toMatchObject({ url: '/', urlAfterRedirects: '/home', id: 1 });
  });

  it('pushes history entries, honors replaceUrl and ignores the current URL', async () => {
    const t = setup([
      { path: 'a', component: A },
      { path: 'b', component: B },
    ]);
    expect(await t.router.navigateByUrl('/a')).toBe(true);
    expect(await t.router.navigate(['/b'], { queryParams: { q: 1 }, state: { s: 1 } })).toBe(true);
    expect(t.history.path()).toBe('/b?q=1');
    expect(t.history.state()).toEqual({ s: 1 });
    expect(t.history.length).toBe(3);
    expect(await t.router.navigateByUrl('/a', { replaceUrl: true })).toBe(true);
    expect(t.history.length).toBe(3);
    const before = t.events.length;
    expect(await t.router.navigateByUrl('/a')).toBe(true);
    expect(t.events.length).toBe(before); // no navigation
  });

  it('follows back/forward (popstate)', async () => {
    const t = setup([
      { path: 'a', component: A },
      { path: 'b', component: B },
    ]);
    await t.router.navigateByUrl('/a');
    await t.router.navigateByUrl('/b');
    t.history.back();
    await vi.waitFor(() => {
      expect(t.router.url()).toBe('/a');
    });
    expect(
      t.events.find((e) => e.type === 'NavigationStart' && e.url === '/a' && e.id === 3),
    ).toMatchObject({
      navigationTrigger: 'popstate',
    });
    expect(t.history.length).toBe(3); // nothing pushed
    t.history.forward();
    await vi.waitFor(() => {
      expect(t.router.url()).toBe('/b');
    });
  });

  it('rejects with LIPI-RT007 when nothing matches, and LIPI-RT006 on redirect loops', async () => {
    const t = setup([
      { path: 'a', component: A },
      { path: 'x', redirectTo: 'y' },
      { path: 'y', redirectTo: 'x' },
    ]);
    await expect(t.router.navigateByUrl('/nope')).rejects.toThrow(
      /LIPI-RT007: No route matches the URL '\/nope'/,
    );
    expect(t.events.at(-1)).toMatchObject({ type: 'NavigationError', url: '/nope' });
    await expect(t.router.navigateByUrl('/x')).rejects.toThrow(/LIPI-RT006/);
    // A failed navigation keeps the previous state; the next one works.
    expect(await t.router.navigateByUrl('/a')).toBe(true);
  });

  it('cancels a navigation that is superseded', async () => {
    const gate = deferred<boolean>();
    const t = setup([
      { path: 'slow', component: A, canActivate: [() => gate.promise] },
      { path: 'fast', component: B },
    ]);
    const slow = t.router.navigateByUrl('/slow');
    const fast = t.router.navigateByUrl('/fast');
    expect(t.log()).toContain('NavigationCancel(superseded) /slow');
    expect(await slow).toBe(false);
    expect(await fast).toBe(true);
    gate.resolve(true);
    await Promise.resolve();
    expect(t.router.url()).toBe('/fast');
    expect(t.active()).toEqual(['fast']);
  });

  it('exposes isActive and createUrlTree as reactive reads', async () => {
    const t = setup([{ path: 'users/:id', component: A }]);
    const active = computed(() => t.router.isActive('/users', false));
    const exact = computed(() => t.router.isActive('/users/1', true));
    const link = computed(() =>
      String(t.router.createUrlTree(['/x'], { queryParamsHandling: 'preserve' })),
    );
    expect([active(), exact(), link()]).toEqual([false, false, '/x']);
    await t.router.navigateByUrl('/users/1?tab=a');
    expect([active(), exact(), link()]).toEqual([true, false, '/x?tab=a']);
    await t.router.navigateByUrl('/users/1');
    expect(exact()).toBe(true);
  });
});

describe('activated routes', () => {
  it('reuses the route (same config) and updates its signals', async () => {
    const t = setup([{ path: 'users', component: A, children: [{ path: ':id', component: B }] }]);
    await t.router.navigateByUrl('/users/1');
    const users = t.router.root.firstChild();
    const user = users?.firstChild() as ActivatedRoute;
    const seen: string[] = [];
    const stop = effect(() => {
      seen.push(user.params()['id'] ?? '');
    });
    await t.router.navigateByUrl('/users/2?x=1#f');
    expect(t.router.root.firstChild()).toBe(users);
    expect(users?.firstChild()).toBe(user);
    expect(seen).toEqual(['1', '2']);
    expect(user.queryParams()).toEqual({ x: '1' });
    expect(user.fragment()).toBe('f');
    expect(user.url()).toEqual(['2']);
    expect(user.snapshot.params).toEqual({ id: '2' });
    expect(user.parent).toBe(users);
    expect(user.pathFromRoot).toEqual([t.router.root, users, user]);
    expect(user.component).toBe(B);
    // Query-only change: params unchanged, so the effect doesn't rerun.
    await t.router.navigateByUrl('/users/2?x=2');
    expect(seen).toEqual(['1', '2']);
    await t.router.navigateByUrl('/users');
    expect(users?.firstChild()).toBeNull();
    stop.destroy();
  });

  it('inherits params and data from empty-path and componentless parents', async () => {
    const t = setup([
      {
        path: 'org/:org',
        data: { section: 'org' },
        children: [
          { path: '', component: A, data: { page: 'home' } },
          { path: 'team/:team', component: B, children: [{ path: 'm/:m', component: A }] },
        ],
      },
    ]);
    await t.router.navigateByUrl('/org/lipi');
    let leaf = t.router.routerState.leaf;
    expect(leaf.params).toEqual({ org: 'lipi' });
    expect(leaf.data).toEqual({ section: 'org', page: 'home' });
    await t.router.navigateByUrl('/org/lipi/team/core/m/7');
    leaf = t.router.routerState.leaf;
    // m/:m's parent has a component and m isn't empty-path: no inheritance.
    expect(leaf.params).toEqual({ m: '7' });
    expect(leaf.parent?.params).toEqual({ org: 'lipi', team: 'core' });
  });

  it("inherits everything with paramsInheritance: 'always'", async () => {
    const t = setup(
      [{ path: 'a/:x', component: A, data: { d: 1 }, children: [{ path: 'b/:y', component: B }] }],
      '/',
      { paramsInheritance: 'always' },
    );
    await t.router.navigateByUrl('/a/1/b/2');
    expect(t.router.routerState.leaf.params).toEqual({ x: '1', y: '2' });
    expect(t.router.routerState.leaf.data).toEqual({ d: 1 });
  });
});

describe('guards', () => {
  it('cancels on false and keeps the URL', async () => {
    const t = setup([
      { path: 'a', component: A },
      { path: 'no', component: B, canActivate: [() => false] },
    ]);
    await t.router.navigateByUrl('/a');
    expect(await t.router.navigateByUrl('/no')).toBe(false);
    expect(t.log().at(-1)).toBe('NavigationCancel(guard) /no');
    expect(t.router.url()).toBe('/a');
    expect(t.history.path()).toBe('/a');
  });

  it('redirects on a UrlTree without keeping the blocked URL in the history', async () => {
    const t = setup([
      { path: 'login', component: A },
      {
        path: 'admin',
        component: B,
        canActivate: [() => inject(Router).parseUrl('/login?next=admin')],
      },
    ]);
    expect(await t.router.navigateByUrl('/admin')).toBe(true);
    expect(t.router.url()).toBe('/login?next=admin');
    expect(t.history.length).toBe(2); // '/', '/login?next=admin'
    expect(t.log()).toContain('NavigationCancel(redirect) /admin');
  });

  it('runs canActivateChild of every ancestor, then canActivate, top-down, with snapshots', async () => {
    const calls: string[] = [];
    const t = setup([
      {
        path: 'p',
        canActivateChild: [(child) => (calls.push(`p:child ${child.routeConfig?.path}`), true)],
        canActivate: [() => (calls.push('p'), true)],
        children: [
          {
            path: 'c/:id',
            component: A,
            canActivateChild: [(child) => (calls.push(`c:child ${child.routeConfig?.path}`), true)],
            canActivate: [
              (route, state) => (calls.push(`c ${route.params['id']} ${state.url}`), true),
            ],
            children: [{ path: 'g', component: B, canActivate: [() => (calls.push('g'), true)] }],
          },
        ],
      },
    ]);
    await t.router.navigateByUrl('/p/c/1/g');
    expect(calls).toEqual(['p', 'p:child c/:id', 'c 1 /p/c/1/g', 'p:child g', 'c:child g', 'g']);
    // Params change on a kept route: its guards run again; routes whose own
    // params are unchanged (g doesn't inherit c's) are not checked again.
    calls.length = 0;
    await t.router.navigateByUrl('/p/c/2/g');
    expect(calls).toEqual(['p:child c/:id', 'c 2 /p/c/2/g']);
  });

  it('runs canDeactivate with the routed component, deepest first', async () => {
    const calls: string[] = [];
    const instance = { dirty: true };
    const t = setup([
      {
        path: 'edit',
        component: A,
        canDeactivate: [
          (component: { dirty: boolean } | null, current, _state, next) => {
            calls.push(`${current.routeConfig?.path} → ${next.url}`);
            return !component?.dirty;
          },
        ],
      },
      { path: 'other', component: B },
    ]);
    await t.router.navigateByUrl('/edit');
    setRoutedComponent(t.router.root.firstChild() as ActivatedRoute, instance);
    expect(await t.router.navigateByUrl('/other')).toBe(false);
    instance.dirty = false;
    expect(await t.router.navigateByUrl('/other')).toBe(true);
    expect(calls).toEqual(['edit → /other', 'edit → /other']);
  });

  it('runs canDeactivate of a kept route whose params change', async () => {
    const calls: string[] = [];
    const instance = { dirty: true };
    const t = setup([
      {
        path: 'edit/:id',
        component: A,
        canDeactivate: [
          (component: { dirty: boolean } | null, current, _state, next) => {
            calls.push(`${String(current.params['id'])} → ${next.url}`);
            return !component?.dirty;
          },
        ],
      },
    ]);
    await t.router.navigateByUrl('/edit/1');
    setRoutedComponent(t.router.root.firstChild() as ActivatedRoute, instance);
    expect(await t.router.navigateByUrl('/edit/2')).toBe(false);
    expect(t.router.url()).toBe('/edit/1');
    // Only the query changes: the route's params are the same, no guard.
    expect(await t.router.navigateByUrl('/edit/1?tab=x')).toBe(true);
    instance.dirty = false;
    expect(await t.router.navigateByUrl('/edit/2')).toBe(true);
    expect(calls).toEqual(['1 → /edit/2', '1 → /edit/2']);
  });

  it('runs in an injection context and rejects invalid results (LIPI-RT005)', async () => {
    const ALLOWED = new InjectionToken<boolean>('ALLOWED', {
      providedIn: 'root',
      factory: () => true,
    });
    const t = setup([
      { path: 'ok', component: A, canActivate: [() => inject(ALLOWED)] },
      { path: 'bad', component: B, canActivate: [() => 'yes' as unknown as boolean] },
    ]);
    expect(await t.router.navigateByUrl('/ok')).toBe(true);
    await expect(t.router.navigateByUrl('/bad')).rejects.toThrow(
      /LIPI-RT005: A canActivate guard of route '[^']*' returned the string 'yes'/,
    );
  });

  it('restores the URL after a cancelled back navigation', async () => {
    let allow = true;
    const t = setup([
      { path: 'a', component: A, canActivate: [() => allow] },
      { path: 'b', component: B },
    ]);
    await t.router.navigateByUrl('/a');
    await t.router.navigateByUrl('/b');
    allow = false;
    t.history.back();
    await vi.waitFor(() => {
      expect(t.log().at(-1)).toBe('NavigationCancel(guard) /a');
    });
    expect(t.history.path()).toBe('/b');
    expect(t.router.url()).toBe('/b');
  });
});

describe('resolvers', () => {
  it('adds resolved values to data, reruns them on params changes only', async () => {
    let calls = 0;
    const t = setup([
      {
        path: 'users/:id',
        component: A,
        data: { title: 'User' },
        resolve: {
          user: (route) => {
            calls++;
            return Promise.resolve({ id: route.params['id'] });
          },
        },
      },
    ]);
    await t.router.navigateByUrl('/users/1');
    const route = t.router.root.firstChild() as ActivatedRoute;
    expect(route.data()).toEqual({ title: 'User', user: { id: '1' } });
    await t.router.navigateByUrl('/users/1?q=1');
    expect(calls).toBe(1);
    expect(route.data()).toEqual({ title: 'User', user: { id: '1' } });
    await t.router.navigateByUrl('/users/2');
    expect(calls).toBe(2);
    expect(route.data()['user']).toEqual({ id: '2' });
  });

  it('turns resolver errors into navigation errors', async () => {
    const t = setup([
      { path: 'x', component: A, resolve: { v: () => Promise.reject(new Error('boom')) } },
    ]);
    await expect(t.router.navigateByUrl('/x')).rejects.toThrow('boom');
    expect(t.events.at(-1)?.type).toBe('NavigationError');
  });
});

describe('lazy loading', () => {
  it('loads components once (default exports too) before activation', async () => {
    const load = vi.fn(() => Promise.resolve({ default: Lazy }));
    const t = setup([
      { path: 'lazy', loadComponent: load },
      { path: 'a', component: A },
    ]);
    await t.router.navigateByUrl('/lazy');
    expect(t.router.root.firstChild()?.component).toBe(Lazy);
    await t.router.navigateByUrl('/a');
    await t.router.navigateByUrl('/lazy');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reports non-components (LIPI-RT008) and retries failed loads', async () => {
    let attempt = 0;
    const t = setup([
      { path: 'bad', loadComponent: () => Promise.resolve(class NotAComponent {}) },
      {
        path: 'flaky',
        loadComponent: () => (++attempt === 1 ? Promise.reject(new Error('offline')) : A),
      },
    ]);
    await expect(t.router.navigateByUrl('/bad')).rejects.toThrow(/LIPI-RT008/);
    await expect(t.router.navigateByUrl('/flaky')).rejects.toThrow('offline');
    expect(await t.router.navigateByUrl('/flaky')).toBe(true);
  });

  it('loads and validates child routes', async () => {
    const t = setup([
      {
        path: 'feature',
        loadChildren: () => Promise.resolve({ default: [{ path: 'x/:id', component: A }] }),
      },
      { path: 'broken', loadChildren: () => [{ path: '/bad', component: A }] },
    ]);
    await t.router.navigateByUrl('/feature/x/5');
    expect(t.router.routerState.leaf.params).toEqual({ id: '5' });
    await expect(t.router.navigateByUrl('/broken/x')).rejects.toThrow(
      /LIPI-RT001: Invalid route 'broken\/\/bad'/,
    );
  });
});

describe('route providers', () => {
  it('creates one environment injector per route, used by guards, resolvers and children', async () => {
    const API = new InjectionToken<{ name: string }>('API');
    const destroyed = vi.fn();
    const t = setup([
      {
        path: 'admin',
        providers: [
          { provide: API, useFactory: () => ({ name: 'admin-api', ngOnDestroy: destroyed }) },
        ],
        canActivate: [() => inject(API).name === 'admin-api'],
        children: [
          {
            path: 'users',
            component: A,
            resolve: { api: () => inject(API).name },
          },
        ],
      },
      { path: 'home', component: B },
    ]);
    await t.router.navigateByUrl('/admin/users');
    const leaf = t.router.routerState.leaf;
    expect(leaf.data).toEqual({ api: 'admin-api' });
    const routeInjector = leaf.injector;
    expect(routeInjector).not.toBe(t.injector);
    expect(routeInjector?.get(API)).toBe(t.router.routerState.root.firstChild?.injector?.get(API));
    // Kept for the application's lifetime, destroyed with the router.
    await t.router.navigateByUrl('/home');
    await t.router.navigateByUrl('/admin/users');
    expect(t.router.routerState.leaf.injector).toBe(routeInjector);
    expect(destroyed).not.toHaveBeenCalled();
    t.injector.destroy();
    expect(destroyed).toHaveBeenCalledTimes(1);
  });
});

describe('lifecycle', () => {
  it('provides the root ActivatedRoute and validates routes eagerly', () => {
    const t = setup([{ path: 'a', component: A }]);
    expect(t.injector.get(ActivatedRoute)).toBe(t.router.root);
    expect(t.router.routes).toHaveLength(1);
    expect(() => provideRouter([{ path: '/x', component: A }])).toThrow(/LIPI-RT001/);
  });

  it('stops listening and cancels the active navigation when destroyed', async () => {
    const gate = deferred<boolean>();
    const t = setup([
      { path: 'a', component: A },
      { path: 'slow', component: B, canActivate: [() => gate.promise] },
    ]);
    await t.router.navigateByUrl('/a');
    const pending = t.router.navigateByUrl('/slow');
    t.injector.destroy();
    expect(await pending).toBe(false);
    expect(t.log().at(-1)).toBe('NavigationCancel(destroyed) /slow');
    t.history.back(); // no listener any more
    expect(await t.router.navigateByUrl('/a')).toBe(false);
    gate.resolve(true);
  });

  it('isolates throwing event listeners', async () => {
    const t = setup([{ path: 'a', component: A }]);
    const errors: unknown[] = [];
    const onError = (e: unknown) => errors.push(e);
    process.on('uncaughtException', onError);
    try {
      const sub = t.router.events.subscribe(() => {
        throw new Error('listener');
      });
      expect(await t.router.navigateByUrl('/a')).toBe(true);
      sub.unsubscribe();
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      process.off('uncaughtException', onError);
    }
    expect(errors.length).toBeGreaterThan(0);
    expect(t.router.url()).toBe('/a');
  });

  it('accepts a UrlTree', async () => {
    const t = setup([{ path: 'a', component: A }]);
    expect(await t.router.navigateByUrl(new UrlTree(['a'], { q: '1' }))).toBe(true);
    expect(t.router.url()).toBe('/a?q=1');
  });
});

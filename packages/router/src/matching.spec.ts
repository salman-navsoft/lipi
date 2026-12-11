import { describe, expect, it } from 'vitest';
import { createEnvironmentInjector, type Injector } from '@lipi-js/core';
import { createUrlTree } from './commands.js';
import { validateRoutes, type Route, type Routes } from './config.js';
import { applyRedirect, matchPath, matchRoutes, type MatchHooks } from './recognize.js';
import { ActivatedRouteSnapshot } from './state.js';
import type { UrlTree } from './url.js';
import { parseUrl, serializeUrl } from './url.js';

class A {}
class B {}

describe('validateRoutes', () => {
  const invalid = (routes: unknown, message: RegExp): void => {
    expect(() => {
      validateRoutes(routes);
    }).toThrow(message);
  };

  it('accepts a typical configuration', () => {
    expect(() => {
      validateRoutes([
        { path: '', redirectTo: 'home', pathMatch: 'full' },
        { path: 'home', component: A },
        { path: 'users/:id', component: B, data: { x: 1 }, resolve: { u: () => 1 } },
        { path: 'admin', canActivate: [() => true], children: [{ path: '', component: A }] },
        { path: 'lazy', loadComponent: () => A },
        { path: 'feature', loadChildren: () => [] },
        { path: '**', component: B },
      ]);
    }).not.toThrow();
  });

  it('reports configuration errors with the route path', () => {
    invalid({}, /LIPI-RT001: Routes must be an array/);
    invalid([{ component: A }], /needs a string 'path'/);
    invalid([{ path: '/a', component: A }], /'\/a'.*must not start with '\/'/);
    invalid([{ path: 'a//b', component: A }], /empty segment/);
    invalid([{ path: 'a/:', component: A }], /parameter needs a name/);
    invalid([{ path: 'a/**', component: A }], /whole path/);
    invalid([{ path: 'a', pathMatch: 'exact', component: A }], /'prefix' or 'full'/);
    invalid([{ path: 'a' }], /needs 'component'/);
    invalid([{ path: 'a', component: A, loadComponent: () => A }], /not both/);
    invalid([{ path: 'a', children: [], loadChildren: () => [] }], /not both/);
    invalid([{ path: 'a', redirectTo: 'b', component: A }], /can't be combined with 'component'/);
    invalid([{ path: '', redirectTo: 'b' }], /needs 'pathMatch'/);
    invalid([{ path: '**', children: [] }], /can't have children/);
    invalid([{ path: 'a', component: A, canActivate: () => true }], /array of functions/);
    invalid([{ path: 'a', component: A, resolve: { x: 1 } }], /map keys to functions/);
    invalid([{ path: 'a', component: 'A' }], /must be a class/);
    invalid(
      [{ path: 'admin', children: [{ path: 'x' }] }],
      /Invalid route 'admin\/x': it needs 'component'/,
    );
  });
});

describe('matchPath', () => {
  it('matches static and :param parts, prefix or full', () => {
    expect(matchPath({ path: 'users/:id' }, ['users', '7', 'edit'])).toEqual({
      consumed: ['users', '7'],
      params: { id: '7' },
    });
    expect(matchPath({ path: 'users/:id', pathMatch: 'full' }, ['users', '7', 'edit'])).toBeNull();
    expect(matchPath({ path: 'users' }, ['user'])).toBeNull();
    expect(matchPath({ path: 'a/b' }, ['a'])).toBeNull();
    expect(matchPath({ path: '' }, ['x'])).toEqual({ consumed: [], params: {} });
    expect(matchPath({ path: '', pathMatch: 'full' }, ['x'])).toBeNull();
    expect(matchPath({ path: '**' }, ['x', 'y'])).toEqual({ consumed: ['x', 'y'], params: {} });
  });
});

describe('applyRedirect', () => {
  const url = parseUrl('/old/5/rest?q=1#f');
  it('substitutes params and keeps the rest, query and fragment', () => {
    const route: Route = { path: 'old/:id', redirectTo: 'new/:id' };
    expect(serializeUrl(applyRedirect(route, { id: '5' }, ['app'], ['rest'], url))).toBe(
      '/app/new/5/rest?q=1#f',
    );
    const absolute: Route = { path: 'old/:id', redirectTo: '/top/:id?z=2' };
    expect(serializeUrl(applyRedirect(absolute, { id: '5' }, ['app'], [], url))).toBe(
      '/top/5?z=2#f',
    );
  });
  it('reports unknown params', () => {
    expect(() => applyRedirect({ path: 'a', redirectTo: 'b/:id' }, {}, [], [], url)).toThrow(
      /LIPI-RT003.*':id'/,
    );
  });
});

describe('matchRoutes', () => {
  const root: Injector = createEnvironmentInjector([], null);
  const hooks: MatchHooks = {
    injectorFor: (_route, parent) => parent,
    loadChildren: (route) => Promise.resolve((route.loadChildren as () => Routes)()),
    canMatch: async (route, segments) => {
      for (const g of route.canMatch ?? []) {
        const r = await g(route, segments);
        if (r !== true) return r;
      }
      return true;
    },
  };
  const match = async (routes: Routes, url: string) => {
    const tree = parseUrl(url);
    const outcome = await matchRoutes(routes, tree.segments, [], root, tree, hooks);
    if (outcome.kind !== 'match') return outcome.kind === 'none' ? null : outcome;
    return outcome.chain.map((m) => ({
      path: m.route.path,
      url: m.segments.join('/'),
      ...m.params,
    }));
  };

  it('matches nested routes depth first, with params per level', async () => {
    const routes: Routes = [
      { path: 'users', component: A, children: [{ path: ':id', component: B }] },
    ];
    expect(await match(routes, '/users/9')).toEqual([
      { path: 'users', url: 'users' },
      { path: ':id', url: '9', id: '9' },
    ]);
    // A parent with nothing left to match is active without a child.
    expect(await match(routes, '/users')).toEqual([{ path: 'users', url: 'users' }]);
  });

  it('backtracks when children cannot match the rest', async () => {
    const routes: Routes = [
      { path: 'a', component: A, children: [{ path: 'x', component: B }] },
      { path: 'a/y', component: B },
      { path: '**', component: A },
    ];
    expect(await match(routes, '/a/y')).toEqual([{ path: 'a/y', url: 'a/y' }]);
    expect(await match(routes, '/a/z')).toEqual([{ path: '**', url: 'a/z' }]);
  });

  it('requires leaves to consume the whole URL, and returns null when nothing matches', async () => {
    expect(await match([{ path: 'a', component: A }], '/a/b')).toBeNull();
    expect(await match([{ path: '', component: A }], '/')).toEqual([{ path: '', url: '' }]);
    expect(await match([{ path: '', component: A }], '/x')).toBeNull();
  });

  it('matches empty-path parents (layout routes)', async () => {
    const routes: Routes = [
      { path: '', component: A, children: [{ path: 'about', component: B }] },
    ];
    expect(await match(routes, '/about')).toEqual([
      { path: '', url: '' },
      { path: 'about', url: 'about' },
    ]);
  });

  it('returns redirects from redirectTo routes', async () => {
    const routes: Routes = [
      { path: 'legacy', children: [{ path: 'item/:id', redirectTo: 'items/:id' }] },
    ];
    const outcome = await match(routes, '/legacy/item/3?x=1');
    expect(outcome).toMatchObject({ kind: 'redirect' });
    expect(String((outcome as { tree: UrlTree }).tree)).toBe('/legacy/items/3?x=1');
  });

  it('skips routes rejected by canMatch, and reports canMatch redirects', async () => {
    const login = parseUrl('/login');
    const routes: Routes = [
      { path: 'p', canMatch: [() => false], component: A },
      { path: 'p', canMatch: [() => Promise.resolve(true)], component: B },
      { path: 'q', canMatch: [() => login], component: B },
    ];
    expect(await match(routes, '/p')).toEqual([{ path: 'p', url: 'p' }]);
    expect((await matchRoutes(routes, ['p'], [], root, parseUrl('/p'), hooks)).kind).toBe('match');
    const outcome = await matchRoutes(routes, ['q'], [], root, parseUrl('/q'), hooks);
    expect(outcome).toEqual({ kind: 'guard-redirect', tree: login });
  });

  it('loads children lazily', async () => {
    const routes: Routes = [
      { path: 'feature', loadChildren: () => [{ path: ':id', component: A }] },
    ];
    expect(await match(routes, '/feature/1')).toEqual([
      { path: 'feature', url: 'feature' },
      { path: ':id', url: '1', id: '1' },
    ]);
  });
});

describe('createUrlTree', () => {
  /** A snapshot chain: each entry is the url segments of one level. */
  function chain(...levels: string[][]): ActivatedRouteSnapshot {
    let parent = new ActivatedRouteSnapshot({
      url: [],
      params: {},
      queryParams: {},
      fragment: null,
      routeConfig: null,
      parent: null,
      component: null,
    });
    for (const url of levels) {
      parent = new ActivatedRouteSnapshot({
        url,
        params: {},
        queryParams: {},
        fragment: null,
        routeConfig: { path: url.join('/') || '', component: A },
        parent,
        component: A,
      });
    }
    return parent;
  }
  const at = (...levels: string[][]) => ({ snapshot: chain(...levels) });
  const current = parseUrl('/users/7?tab=info&x=1');
  const make = (commands: unknown[], options = {}) =>
    String(createUrlTree(current, commands, options));

  it('builds absolute URLs from strings and numbers', () => {
    expect(make(['/users', 42, 'edit'])).toBe('/users/42/edit');
    // Later commands are one segment each, taken literally (as in Angular).
    expect(make(['/a/b/', 'c'])).toBe('/a/b/c');
    expect(make(['/files', 'a/b', '..', '.'])).toBe('/files/a%2Fb/%2E%2E/%2E');
    expect(make(['users'])).toBe('/users'); // no relativeTo: relative to the root
  });

  it('resolves relative commands against a route; leading .. go up one route each', () => {
    const route = at(['users'], ['7']);
    expect(make(['edit'], { relativeTo: route })).toBe('/users/7/edit');
    expect(make(['../8'], { relativeTo: route })).toBe('/users/8');
    expect(make(['..', '..', 'home'], { relativeTo: route })).toBe('/home');
    // A route spanning two segments is left as a whole.
    expect(make(['../x'], { relativeTo: at(['users', '7']) })).toBe('/x');
    // Empty-path routes are skipped.
    expect(make(['../x'], { relativeTo: at(['users'], []) })).toBe('/x');
    expect(make([''], { relativeTo: route })).toBe('/users/7');
    expect(make(['./a/../b'], { relativeTo: route })).toBe('/users/7/b');
    expect(() => make(['../../..'], { relativeTo: route })).toThrow(/LIPI-RT004.*too many/);
  });

  it('adds, preserves or merges query params, and sets the fragment', () => {
    expect(make(['/a'], { queryParams: { q: 'x' }, fragment: 'top' })).toBe('/a?q=x#top');
    expect(make(['/a'], { queryParamsHandling: 'preserve', queryParams: { q: 1 } })).toBe(
      '/a?tab=info&x=1',
    );
    expect(make(['/a'], { queryParamsHandling: 'merge', queryParams: { x: null, y: 2 } })).toBe(
      '/a?tab=info&y=2',
    );
  });

  it('keeps script-like and external-looking commands inside the app', () => {
    expect(make(['javascript:alert(1)'])).toBe('/javascript:alert(1)');
    expect(make(['//evil.test', 'x'])).toBe('/evil.test/x');
    expect(make(['https://evil.test'])).toBe('/https:/evil.test');
  });

  it('rejects unsupported commands', () => {
    expect(() => make(['/a', { matrix: 1 }])).toThrow(/LIPI-RT004.*index 1 is an object/);
    expect(() => make([null])).toThrow(/index 0 is a null/);
  });
});

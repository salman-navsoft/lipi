# @lipi-js/router

Client-side routing: route matching, `<router-outlet>`, `routerLink`,
guards, resolvers, lazy loading and history integration. Route state is
exposed as signals.

Dependencies: `@lipi-js/core`, `@lipi-js/runtime`.

## Setup

```ts
import { bootstrapApplication } from '@lipi-js/platform-browser';
import { provideRouter, type Routes } from '@lipi-js/router';

const routes: Routes = [
  { path: '', component: HomePage, pathMatch: 'full' },
  {
    path: 'users',
    component: UsersPage,
    providers: [UsersService], // route-level services
    resolve: { users: () => inject(UsersService).list() },
    children: [{ path: ':id', component: UserPage }],
  },
  { path: 'about', loadComponent: () => import('./about.page.js') }, // separate chunk
  { path: 'admin', component: AdminPage, canActivate: [signedIn] },
  { path: 'people/:id', redirectTo: '/users/:id' },
  { path: '**', component: NotFoundPage },
];

bootstrapApplication(App, { providers: [provideRouter(routes)] });
```

```html
<!-- app.component.html (imports: [RouterOutlet, RouterLink, RouterLinkActive]) -->
<nav>
  <a routerLink="/users" routerLinkActive="active" ariaCurrentWhenActive="page">Users</a>
</nav>
<router-outlet />
```

`provideRouter(routes, options)` validates the routes immediately
(`LIPI-RT001`). Options:

| Option              | Values                                   | Default     |
| ------------------- | ---------------------------------------- | ----------- |
| `history`           | `'path'`, `'hash'`, or a `RouterHistory` | `'path'`    |
| `paramsInheritance` | `'emptyOnly'`, `'always'`                | `emptyOnly` |

- **`'path'`** (`BrowserHistory`) uses the History API with real paths and
  honors `<base href>`. The server must serve the app for every route.
- **`'hash'`** (`HashHistory`) keeps the URL in the hash (`/#/users`).
- **`new MemoryHistory('/start')`** keeps the history in memory, for tests.

## Routes

| Field                             | Meaning                                                                                         |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| `path`                            | `'users/:id'`, `''`, or `'**'` (any remaining URL). Relative to the parent; no leading `/`.     |
| `pathMatch`                       | `'prefix'` (default) or `'full'`. An empty-path redirect must set it.                           |
| `component` / `loadComponent`     | The component, or a loader returning it (or a module with a `default` export).                  |
| `children` / `loadChildren`       | Child routes, or a loader returning them (validated when loaded).                               |
| `redirectTo`                      | `'/abs/:id'` or `'relative'`; `:name` takes the matched parameter. Query and fragment are kept. |
| `data`, `resolve`                 | Static data, and resolvers whose results are added to `data`.                                   |
| `canActivate`, `canActivateChild` | Guards for entering the route, or any of its descendants.                                       |
| `canDeactivate`, `canMatch`       | Guards for leaving (gets the component instance), and for matching at all.                      |
| `providers`                       | Services for the route and its descendants (see below).                                         |

**Matching:** routes are tried in order, depth first. A route whose
children can't match the rest of the URL is skipped, so a later route can
match. A leaf must consume the whole URL. A parent with nothing left to
match is active without a child (its outlet stays empty). Path segments are
matched case-sensitively.

**Parameters and data** of a route include its parent's when the route has
an empty path or the parent has no component (`'emptyOnly'`), or always
(`'always'`).

## Guards and resolvers

Guards and resolvers are functions run in the route's injection context, so
`inject()` works. They can be async.

```ts
export const signedIn: CanActivateFn = (route, state) =>
  inject(Auth).user() !== null ||
  inject(Router).createUrlTree(['/login'], { queryParams: { next: state.url } });
```

- A guard returns `true` (continue), `false` (cancel) or a `UrlTree`
  (redirect). Anything else is an error (`LIPI-RT005`).
- **Order:** `canDeactivate` of the routes being left (deepest first),
  then, for each route being entered, `canActivateChild` of its ancestors
  and its own `canActivate` (top down), then resolvers (one route at a time,
  top down; a route's resolvers run in parallel).
- **Re-running:** when a navigation keeps a route but its parameters change,
  that route's guards and resolvers run again. Query-only changes don't
  re-run them.
- **Redirects:** a guard redirect replaces the blocked navigation; the
  blocked URL is not added to the history. Redirects from `redirectTo`
  happen inside the navigation (more than 32 in a row is `LIPI-RT006`).

## Components and state

`<router-outlet>` renders the component of the route at its level, as the
outlet's next sibling. A nested outlet, inside a routed component, renders
the child route. Children of componentless routes render in the parent's
outlet. The outlet emits `(activate)` and `(deactivate)` with the component
instance.

```ts
@Component({ selector: 'app-user', template: '<h2>{{ user()?.name }}</h2>' })
export class UserPage {
  private readonly route = inject(ActivatedRoute);
  readonly id = computed(() => this.route.params()['id']);
  readonly user = computed(() => this.route.data()['user'] as User);
}
```

- `ActivatedRoute` has the signals `params`, `queryParams`, `fragment`,
  `data`, `url` and `firstChild`, plus `parent`, `routeConfig`,
  `component`, `pathFromRoot` and `snapshot` (an `ActivatedRouteSnapshot`).
- **Reuse:** a navigation that keeps a route (same configuration at the same
  level) keeps its component instance. Only the signals change, so
  `/users/1` → `/users/2` updates bindings without re-creating the page.
- **Route `providers`:** each route with providers gets an environment
  injector, created the first time the route is matched and destroyed with
  the application. Routed components see their component tree first, then
  the route's providers, then the application's (ADR-023).

## Router

| Member                                      | Description                                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `navigateByUrl(url, { replaceUrl, state })` | Resolves `true` when done, `false` when cancelled; rejects on errors. The current URL is a no-op. |
| `navigate(commands, extras)`                | Same, with commands (below).                                                                      |
| `createUrlTree(commands, extras)`           | Builds a `UrlTree`.                                                                               |
| `parseUrl`, `serializeUrl`, `externalUrl`   | `externalUrl` gives the `href` (with the base path or `#`).                                       |
| `isActive(url, exact \| options)`           | Reactive.                                                                                         |
| `url`, `navigated`, `navigating`            | Signals. `navigating` suits loading indicators.                                                   |
| `root`, `routerState`, `routes`             | The live root route, the last completed state, the configuration.                                 |
| `events.subscribe(fn)`                      | Navigation events (below).                                                                        |
| `initialNavigation()`                       | Navigates to the current history URL once. The first outlet calls it.                             |

**Commands:** `['/users', id, 'edit']` is absolute. Relative commands are
resolved against `relativeTo` (`routerLink` uses the enclosing route). The
first command is a path (`'../edit/2'`): a leading `..` goes up one route (a
route like `users/:id` counts once), later `..` remove one segment. Every
later command is one segment, taken literally as in Angular:
`['/files', 'a/b']` is `/files/a%2Fb`, so a parameter value can't change the
path (a leading run of `'..'` commands, `['..', '..', 'home']`, also climbs). Options: `queryParams`, `fragment`,
`queryParamsHandling: 'merge' | 'preserve'` (null values remove keys).

**Events**, in order: `NavigationStart` (with `navigationTrigger`
`imperative` or `popstate`), `RoutesRecognized`, `GuardsCheckStart`,
`GuardsCheckEnd`, `ResolveStart`, `ResolveEnd`, `NavigationEnd`. A
navigation that stops early ends with `NavigationCancel` (`code`:
`superseded`, `guard`, `redirect`, `destroyed`) or `NavigationError`. A
throwing listener doesn't affect navigation or other listeners.

**History:** the URL is updated when a navigation completes. Back and
forward run a navigation; if a guard cancels it, the previous URL is put
back with `replaceState` (the browser history entry keeps its position).
Errors of navigations without a caller (back/forward, initial, link
clicks) are logged with `console.error`.

## Links

- **`[routerLink]`** takes a string or command array, plus `queryParams`,
  `fragment`, `queryParamsHandling`, `replaceUrl`, `state` and
  `relativeTo`. On `<a>` and `<area>` it sets `href` and leaves modified
  clicks (Ctrl/⌘/Shift/Alt), non-left buttons and `target` other than
  `_self` to the browser. On other elements, any click navigates.
- **`[routerLinkActive]`** adds classes while a link on the element, or on a
  descendant element, is active. `[routerLinkActiveOptions]` is
  `{ exact: boolean }` or an `IsActiveMatchOptions` object.
  `ariaCurrentWhenActive="page"` sets `aria-current`. Export:
  `#rla="routerLinkActive"` with `rla.isActive()`.

## Security

- URLs are app paths only. `parseUrl` drops empty segments and never reads
  a scheme or host, so `//evil.test` becomes `/evil.test` and
  `https://evil.test` becomes the path `/https:/evil.test`. Link `href`s
  always start with `/` (or the base path, or `#`), never `//` or
  `javascript:`.
- A redirect target from the query string (for example `?next=`) is safe to
  pass to `navigateByUrl`: it can't leave the app.

## Server rendering

- On the server, the router reads the URL from `REQUEST_URL` (it may be
  absolute; only the path, query and hash are used), whatever `history`
  option is set.
- Navigations count as pending tasks, so the render waits for guards,
  resolvers and lazy components.
- If the navigation ends on another URL (a `redirectTo` route or a guard
  redirect), the server response becomes `302` with `Location`.
- With hydration, `<router-outlet>` reuses the server-rendered routed
  component's host and content.

## Not supported (yet)

Named and auxiliary outlets, matrix parameters, custom URL matchers,
`onSameUrlNavigation: 'reload'`, `skipLocationChange`, route titles,
scroll position restoration and route reuse strategies. (Server rendering of
routes is supported; see above.)

Known limitation: a URL with a malformed percent escape (`/u/%E0%A4`) is
kept as text, so after navigation it is shown re-encoded (`/u/%25E0%25A4`).

## Error codes

| Code         | Meaning                                                               |
| ------------ | --------------------------------------------------------------------- |
| `LIPI-RT001` | Invalid route configuration (the message names the route).            |
| `LIPI-RT002` | An `ActivatedRoute` not created by the router was updated (internal). |
| `LIPI-RT003` | `redirectTo` uses a parameter the route doesn't have.                 |
| `LIPI-RT004` | Invalid link commands (objects, or `..` above the root).              |
| `LIPI-RT005` | A guard returned something other than a boolean or a `UrlTree`.       |
| `LIPI-RT006` | More than 32 redirects in one navigation.                             |
| `LIPI-RT007` | No route matches the URL (add a `'**'` route for a not-found page).   |
| `LIPI-RT008` | `loadComponent` didn't resolve to a component class.                  |

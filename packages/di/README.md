# @lipi-js/di

Hierarchical dependency injection. Applications normally import it through
`@lipi-js/core`.

```ts
import { Component, Injectable, InjectionToken, inject, DestroyRef } from '@lipi-js/core';

export const API_URL = new InjectionToken<string>('API_URL');

@Injectable({ providedIn: 'root' })
export class UserService {
  private url = inject(API_URL);
  constructor() {
    inject(DestroyRef).onDestroy(() => console.log('app destroyed'));
  }
}

@Component({ selector: 'app-users', template: '…', providers: [LocalCache] })
export class UsersComponent {
  users = inject(UserService); // root singleton
  cache = inject(LocalCache); // one per <app-users>
}

bootstrapApplication(App, { providers: [{ provide: API_URL, useValue: '/api' }] });
```

## Concepts

- **Tokens:** a class, or an `InjectionToken<T>`. A token can also carry
  `{ providedIn: 'root', factory }`.
- **Providers:**
  - a class;
  - `{ provide, useClass }`, `{ provide, useValue }`;
  - `{ provide, useFactory, deps? }`, where `inject()` also works inside the
    factory;
  - `{ provide, useExisting }` (an alias);
  - `multi: true`, which collects values into an array.

  Later providers override earlier ones.

- **Injectors:**
  - The root injector (`bootstrapApplication`'s `providers`) lazily creates
    `@Injectable({ providedIn: 'root' })` services on first use, so unused
    services cost nothing.
  - Every component has a node injector with its `providers`, chained to its
    parent component's injector, then to the application's. Resolution walks
    up that chain.
  - A node injector can name an `environment` injector
    (`new Injector(providers, parent, { kind: 'node', environment })`). Once a
    lookup has walked the node injectors, it continues there instead of in
    the chain's own environment injectors. The router uses this so routed
    components see their component tree first, then their route's
    `providers`.
  - `mergeWithParent: true` makes a node injector and its parent one level
    for `self`, `skipSelf` and `host`. Directive instances use it, so their
    element counts as "self".
- **`forwardRef(() => Type)`** refers to a class that isn't defined yet
  (typically in that class's own decorator). `useClass` and `useExisting`
  resolve it on first use.
- **`injector.get(token, { optional: true })`** returns `T | null`.
- **`inject(token, { optional, self, skipSelf, host })`** works in injection
  contexts: field initializers and constructors of components and services,
  provider factories, and `runInInjectionContext(injector, fn)`. It does not
  work in lifecycle hooks or event handlers; inject in a field instead.
  - `host` stops at the nearest component injector.
- **Lifecycle:** destroying an injector runs `DestroyRef.onDestroy`
  callbacks, then `ngOnDestroy` of the instances it created (class and
  factory providers, every instance of a `multi` provider), newest first.
  Environment injectors also destroy `useValue` objects; a component's
  injector doesn't, as in Angular. Instances reached through `useExisting`
  aliases belong to their own record. A component's injector is destroyed
  with the component (after its view, effects and `ngOnDestroy`), and the
  application's with `app.destroy()`.

## Error codes

| Code         | Meaning                                                                        |
| ------------ | ------------------------------------------------------------------------------ |
| `LIPI-DI001` | No provider. The message shows the resolution path, e.g. `Users → Api → Http`. |
| `LIPI-DI002` | Circular dependency, with the full chain (`A → B → C → A`).                    |
| `LIPI-DI003` | `inject()` outside an injection context.                                       |
| `LIPI-DI004` | Using a destroyed injector.                                                    |
| `LIPI-DI005` | Invalid provider.                                                              |
| `LIPI-DI006` | The same token provided both with and without `multi`.                         |
| `LIPI-DI007` | `@Injectable` used with legacy (`experimentalDecorators`) decorators.          |
| `LIPI-DI008` | `environment` given to an environment injector (only node injectors take one). |

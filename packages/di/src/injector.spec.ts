import { describe, expect, it, vi } from 'vitest';
import {
  createEnvironmentInjector,
  DestroyRef,
  forwardRef,
  inject,
  Injectable,
  InjectionToken,
  Injector,
  resolveForwardRef,
  runInInjectionContext,
} from './index.js';

const root = () => createEnvironmentInjector([], null, { isRoot: true });

describe('providers', () => {
  it('supports class, value, factory and existing providers', () => {
    class Logger {
      lines: string[] = [];
    }
    class Fancy extends Logger {}
    const API_URL = new InjectionToken<string>('API_URL');
    const PORT = new InjectionToken<number>('PORT');
    const injector = createEnvironmentInjector([
      Logger,
      { provide: API_URL, useValue: 'https://api' },
      {
        provide: PORT,
        useFactory: (url: string) => (url.startsWith('https') ? 443 : 80),
        deps: [API_URL],
      },
      { provide: Fancy, useClass: Fancy },
      { provide: 'alias' as never, useExisting: Logger },
    ]);
    expect(injector.get(Logger)).toBeInstanceOf(Logger);
    expect(injector.get(API_URL)).toBe('https://api');
    expect(injector.get(PORT)).toBe(443);
    expect(injector.get(Fancy)).toBeInstanceOf(Fancy);
    expect(injector.get('alias' as never)).toBe(injector.get(Logger));
  });

  it('creates each provider once per injector', () => {
    const factory = vi.fn(() => ({}));
    const T = new InjectionToken<object>('T');
    const injector = createEnvironmentInjector([{ provide: T, useFactory: factory }]);
    expect(injector.get(T)).toBe(injector.get(T));
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('allows undefined and null values', () => {
    const T = new InjectionToken<string | undefined>('T');
    const N = new InjectionToken<string | null>('N');
    const injector = createEnvironmentInjector([
      { provide: T, useValue: undefined },
      { provide: N, useValue: null },
    ]);
    expect(injector.get(T)).toBeUndefined();
    expect(injector.get(N)).toBeNull();
  });

  it('collects multi providers into an array', () => {
    const HOOKS = new InjectionToken<string[]>('HOOKS');
    const injector = createEnvironmentInjector([
      { provide: HOOKS, useValue: 'a', multi: true },
      [{ provide: HOOKS, useFactory: () => 'b', multi: true }],
    ]);
    expect(injector.get(HOOKS)).toEqual(['a', 'b']);
  });

  it('lets later providers override earlier ones', () => {
    const T = new InjectionToken<string>('T');
    expect(
      createEnvironmentInjector([
        { provide: T, useValue: 'a' },
        { provide: T, useValue: 'b' },
      ]).get(T),
    ).toBe('b');
  });

  it('rejects invalid providers and multi/non-multi mixes', () => {
    expect(() => createEnvironmentInjector([{} as never])).toThrow(/LIPI-DI005: Invalid provider/);
    const T = new InjectionToken<string>('T');
    expect(() => createEnvironmentInjector([{ provide: T } as never])).toThrow(
      /needs one of useClass/,
    );
    expect(() =>
      createEnvironmentInjector([
        { provide: T, useValue: 'a' },
        { provide: T, useValue: 'b', multi: true },
      ]),
    ).toThrow(/LIPI-DI006/);
  });
});

describe('inject()', () => {
  it('resolves dependencies in field initializers and factories', () => {
    @Injectable({ providedIn: 'root' })
    class Config {
      name = 'cfg';
    }
    @Injectable({ providedIn: 'root' })
    class Service {
      config = inject(Config);
    }
    const injector = root();
    expect(injector.get(Service).config).toBe(injector.get(Config));
  });

  it('throws outside an injection context', () => {
    class X {}
    expect(() => inject(X)).toThrow(
      /LIPI-DI003: inject\(X\) must be called from an injection context/,
    );
  });

  it('runInInjectionContext enables inject()', () => {
    const T = new InjectionToken<number>('T');
    const injector = createEnvironmentInjector([{ provide: T, useValue: 7 }]);
    expect(runInInjectionContext(injector, () => inject(T))).toBe(7);
    expect(runInInjectionContext(injector, () => inject(Injector))).toBe(injector);
  });

  it('supports optional, self, skipSelf and host', () => {
    const T = new InjectionToken<string>('T');
    const parent = createEnvironmentInjector([{ provide: T, useValue: 'parent' }]);
    const child = new Injector([{ provide: T, useValue: 'child' }], parent, { kind: 'node' });
    const grandchild = new Injector([], child, { kind: 'node' });
    const MISSING = new InjectionToken<string>('MISSING');
    expect(child.get(MISSING, { optional: true })).toBeNull();
    expect(child.get(T, { skipSelf: true })).toBe('parent');
    expect(grandchild.get(T, { self: true, optional: true })).toBeNull();
    expect(grandchild.get(T)).toBe('child');
    expect(child.get(T, { host: true })).toBe('child');
    // host stops at the nearest component injector
    expect(grandchild.get(T, { host: true, optional: true })).toBeNull();
    expect(parent.get(T, { host: true, optional: true })).toBeNull();
  });
});

describe('providedIn root', () => {
  it('creates root services lazily, once, in the root injector', () => {
    const created = vi.fn();
    @Injectable({ providedIn: 'root' })
    class Store {
      constructor() {
        created();
      }
    }
    const r = root();
    const child = createEnvironmentInjector([], r);
    expect(created).not.toHaveBeenCalled();
    expect(child.get(Store)).toBe(r.get(Store));
    expect(created).toHaveBeenCalledTimes(1);
  });

  it('is not available from a non-root injector without a root ancestor', () => {
    @Injectable({ providedIn: 'root' })
    class Store {}
    expect(() => createEnvironmentInjector([]).get(Store)).toThrow(
      /LIPI-DI001: No provider for Store/,
    );
  });

  it('can be shadowed by a closer provider', () => {
    @Injectable({ providedIn: 'root' })
    class Store {}
    const r = root();
    const node = new Injector([Store], r, { kind: 'node' });
    expect(node.get(Store)).not.toBe(r.get(Store));
  });

  it('supports InjectionToken factories', () => {
    const NOW = new InjectionToken('NOW', { factory: () => 42 });
    expect(root().get(NOW)).toBe(42);
  });

  it('treats @Injectable() without providedIn as requiring a provider', () => {
    @Injectable()
    class Local {}
    expect(() => root().get(Local)).toThrow(/LIPI-DI001/);
    expect(createEnvironmentInjector([Local]).get(Local)).toBeInstanceOf(Local);
  });
});

describe('errors', () => {
  it('names the resolution path for missing dependencies', () => {
    class Http {}
    @Injectable({ providedIn: 'root' })
    class Api {
      http = inject(Http);
    }
    @Injectable({ providedIn: 'root' })
    class Users {
      api = inject(Api);
    }
    expect(() => root().get(Users)).toThrow(
      'LIPI-DI001: No provider for Http (Users → Api → Http).',
    );
  });

  it('detects circular dependencies with the full chain', () => {
    @Injectable({ providedIn: 'root' })
    class A {
      b: unknown = inject(B);
    }
    @Injectable({ providedIn: 'root' })
    class B {
      c: unknown = inject(C);
    }
    @Injectable({ providedIn: 'root' })
    class C {
      a: unknown = inject(A);
    }
    expect(() => root().get(A)).toThrow('LIPI-DI002: Circular dependency: A → B → C → A.');
  });

  it('can retry after a failed creation', () => {
    let fail = true;
    const T = new InjectionToken<string>('T');
    const injector = createEnvironmentInjector([
      {
        provide: T,
        useFactory: () => {
          if (fail) throw new Error('boom');
          return 'ok';
        },
      },
    ]);
    expect(() => injector.get(T)).toThrow('boom');
    fail = false;
    expect(injector.get(T)).toBe('ok');
  });

  it('rejects @Injectable used as a legacy decorator', () => {
    class X {}
    expect(() => {
      (Injectable() as unknown as (t: unknown) => void)(X);
    }).toThrow(/LIPI-DI007/);
  });
});

describe('lifecycle', () => {
  it('destroys created instances (ngOnDestroy) and DestroyRef callbacks, newest first', () => {
    const log: string[] = [];
    class First {
      ngOnDestroy() {
        log.push('first');
      }
    }
    class Second {
      first = inject(First);
      constructor() {
        inject(DestroyRef).onDestroy(() => log.push('destroyRef'));
      }
      ngOnDestroy() {
        log.push('second');
      }
    }
    const injector = createEnvironmentInjector([First, Second]);
    injector.get(Second);
    injector.destroy();
    injector.destroy();
    expect(log).toEqual(['destroyRef', 'second', 'first']);
    expect(injector.destroyed).toBe(true);
    expect(() => injector.get(First)).toThrow(/LIPI-DI004/);
  });

  it('calls ngOnDestroy on provided values once, and supports unregistering callbacks', () => {
    const value = { ngOnDestroy: vi.fn() };
    const T = new InjectionToken<typeof value>('T');
    const injector = createEnvironmentInjector([{ provide: T, useValue: value }]);
    injector.get(T);
    const cb = vi.fn();
    const off = injector.get(DestroyRef).onDestroy(cb);
    off();
    injector.destroy();
    expect(cb).not.toHaveBeenCalled();
    // A useValue object is owned by its provider record, as in Angular.
    expect(value.ngOnDestroy).toHaveBeenCalledTimes(1);
  });

  it('destroys every instance of multi class and factory providers', () => {
    const destroyed: string[] = [];
    class M {
      ngOnDestroy() {
        destroyed.push('class');
      }
    }
    const shared = { ngOnDestroy: () => destroyed.push('value') };
    const MT = new InjectionToken<object[]>('MT');
    const injector = createEnvironmentInjector([
      { provide: MT, useClass: M, multi: true },
      { provide: MT, useFactory: () => new M(), multi: true },
      { provide: MT, useValue: shared, multi: true },
    ]);
    expect(injector.get(MT)).toHaveLength(3);
    injector.destroy();
    expect(destroyed.sort()).toEqual(['class', 'class', 'value']);
  });

  it("node injectors don't destroy useValue objects (often shared), as in Angular", () => {
    const value = { ngOnDestroy: vi.fn() };
    const T = new InjectionToken<typeof value>('T');
    const node = new Injector([{ provide: T, useValue: value }], root(), { kind: 'node' });
    node.get(T);
    node.destroy();
    expect(value.ngOnDestroy).not.toHaveBeenCalled();
  });

  it('does not destroy instances reached through useExisting aliases', () => {
    const destroyed = vi.fn();
    class Shared {
      ngOnDestroy = destroyed;
    }
    const ALIAS = new InjectionToken<Shared>('ALIAS');
    const parent = createEnvironmentInjector([Shared]);
    const child = createEnvironmentInjector([{ provide: ALIAS, useExisting: Shared }], parent);
    expect(child.get(ALIAS)).toBe(parent.get(Shared));
    child.destroy();
    expect(destroyed).not.toHaveBeenCalled(); // owned by the parent
    const local = createEnvironmentInjector([Shared, { provide: ALIAS, useExisting: Shared }]);
    local.get(ALIAS);
    local.get(Shared);
    local.destroy();
    expect(destroyed).toHaveBeenCalledTimes(1); // once, not twice
  });

  it('runs every destroy callback even if one throws', () => {
    const injector = createEnvironmentInjector([]);
    const ref = injector.get(DestroyRef);
    const after = vi.fn();
    ref.onDestroy(after);
    ref.onDestroy(() => {
      throw new Error('cb failed');
    });
    expect(() => {
      injector.destroy();
    }).toThrow('cb failed');
    expect(after).toHaveBeenCalled();
    expect(ref.destroyed).toBe(true);
  });
});

describe('node injectors with an environment injector', () => {
  const TOKEN = new InjectionToken<string>('TOKEN');
  const OTHER = new InjectionToken<string>('OTHER');

  it('checks the node chain first, then the named environment injector instead of the chain’s own', () => {
    const app = createEnvironmentInjector(
      [
        { provide: TOKEN, useValue: 'app' },
        { provide: OTHER, useValue: 'app-other' },
      ],
      null,
      { isRoot: true },
    );
    const route = createEnvironmentInjector([{ provide: TOKEN, useValue: 'route' }], app);
    const outlet = new Injector([], app, { kind: 'node', name: 'outlet' });
    const parentComponent = new Injector([{ provide: OTHER, useValue: 'parent' }], outlet, {
      kind: 'node',
    });
    const bridge = new Injector([], parentComponent, { kind: 'node', environment: route });
    const routed = new Injector([], bridge, { kind: 'node' });
    expect(routed.get(TOKEN)).toBe('route'); // the route's environment, not the app's own entry
    expect(routed.get(OTHER)).toBe('parent'); // node chain first
    expect(outlet.get(TOKEN)).toBe('app'); // unaffected outside the bridge
  });

  it('still reaches the root through the environment injector’s parents', () => {
    @Injectable({ providedIn: 'root' })
    class Api {}
    const app = createEnvironmentInjector([], null, { isRoot: true });
    const route = createEnvironmentInjector([], app);
    const bridge = new Injector([], app, { kind: 'node', environment: route });
    expect(bridge.get(Api)).toBe(app.get(Api));
  });

  it('uses the nearest node injector’s environment', () => {
    const app = createEnvironmentInjector([], null, { isRoot: true });
    const outer = createEnvironmentInjector([{ provide: TOKEN, useValue: 'outer' }], app);
    const inner = createEnvironmentInjector([], outer);
    const outerBridge = new Injector([], app, { kind: 'node', environment: outer });
    const innerBridge = new Injector([], outerBridge, { kind: 'node', environment: inner });
    expect(innerBridge.get(TOKEN)).toBe('outer'); // inner → outer, via the inner environment
    expect(innerBridge.get(OTHER, { optional: true })).toBeNull();
  });

  it('is ignored by host lookups and rejected on environment injectors', () => {
    const app = createEnvironmentInjector([{ provide: TOKEN, useValue: 'app' }], null);
    const route = createEnvironmentInjector([{ provide: TOKEN, useValue: 'route' }], app);
    const bridge = new Injector([], app, { kind: 'node', environment: route });
    expect(bridge.get(TOKEN, { host: true, optional: true })).toBeNull();
    expect(() => new Injector([], app, { environment: route })).toThrow(/LIPI-DI008/);
  });
});

describe('mergeWithParent (directive instance injectors)', () => {
  const T = new InjectionToken<string>('T');
  it('treats the parent as part of the same level for self, skipSelf and host', () => {
    const app = createEnvironmentInjector([{ provide: T, useValue: 'app' }], null);
    const ancestor = new Injector([{ provide: T, useValue: 'ancestor' }], app, { kind: 'node' });
    const element = new Injector([{ provide: T, useValue: 'element' }], ancestor, { kind: 'node' });
    const directive = new Injector([], element, { kind: 'node', mergeWithParent: true });
    expect(directive.get(T)).toBe('element');
    expect(directive.get(T, { self: true })).toBe('element');
    expect(directive.get(T, { host: true })).toBe('element');
    expect(directive.get(T, { skipSelf: true })).toBe('ancestor');
    const plain = new Injector([], element, { kind: 'node' });
    expect(plain.get(T, { self: true, optional: true })).toBeNull();
    expect(plain.get(T, { skipSelf: true })).toBe('element');
  });
});

describe('forwardRef', () => {
  it('resolves useClass and useExisting targets when first used', () => {
    const A = new InjectionToken<object>('A');
    const B = new InjectionToken<object>('B');
    const holder: { Later?: new () => object } = {};
    const injector = createEnvironmentInjector(
      [
        { provide: A, useClass: forwardRef(() => holder.Later as new () => object) },
        { provide: B, useExisting: forwardRef(() => A) },
      ],
      null,
    );
    holder.Later = class Later {};
    expect(injector.get(A)).toBeInstanceOf(holder.Later);
    expect(injector.get(B)).toBe(injector.get(A));
    expect(resolveForwardRef(forwardRef(() => 1))).toBe(1);
    expect(resolveForwardRef(2)).toBe(2);
  });
});

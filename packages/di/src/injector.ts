/**
 * Hierarchical dependency injection (ARCHITECTURE §6).
 *
 * One `Injector` class serves both kinds of injectors:
 * - environment injectors (root/application, later route-level);
 * - node injectors (one per component; its `providers`).
 * Resolution walks from the requesting injector up through its parents.
 * `providedIn: 'root'` services are created lazily in the root injector the
 * first time they are requested, so unused services cost nothing.
 */

/** A class constructor usable as a token. */
export type Type<T = unknown> = new (...args: never[]) => T;
/** An abstract class constructor usable as a token. */
export type AbstractType<T = unknown> = abstract new (...args: never[]) => T;

/** Identifies a dependency: a class or an InjectionToken. */
export type ProviderToken<T> = Type<T> | AbstractType<T> | InjectionToken<T>;

const INJECTABLE_DEF: unique symbol = Symbol.for('lipi.injectableDef') as never;

interface InjectableDef<T> {
  readonly providedIn: 'root' | null;
  readonly factory: () => T;
}

/** A token for values that are not classes (configuration, interfaces, functions). */
export class InjectionToken<T> {
  readonly description: string;
  /** @internal */
  readonly def: InjectableDef<T> | null;

  constructor(description: string, options?: { providedIn?: 'root'; factory: () => T }) {
    this.description = description;
    this.def = options
      ? { providedIn: options.providedIn ?? 'root', factory: options.factory }
      : null;
  }

  toString(): string {
    return `InjectionToken ${this.description}`;
  }
}

/** Marks a class as injectable; `providedIn: 'root'` makes it available app-wide. */
export interface InjectableOptions {
  providedIn?: 'root' | null;
}

/**
 * Marks a class as a service.
 *
 * ```ts
 * @Injectable({ providedIn: 'root' })
 * export class UserService {
 *   private http = inject(HttpClient);
 * }
 * ```
 *
 * Dependencies are obtained with `inject()` in field initializers or the
 * constructor (standard decorators have no parameter injection, ADR-004).
 */
export function Injectable(options: InjectableOptions = {}) {
  return <T extends new () => unknown>(target: T, context: ClassDecoratorContext<T>): void => {
    if (typeof context !== 'object' || (context as { kind?: unknown } | null)?.kind !== 'class') {
      throw new Error(
        "LIPI-DI007: @Injectable must be applied to a class using standard decorators. Remove 'experimentalDecorators' from your tsconfig.",
      );
    }
    const def: InjectableDef<unknown> = {
      providedIn: options.providedIn ?? null,
      factory: () => new target(),
    };
    Object.defineProperty(target, INJECTABLE_DEF, { value: def, enumerable: false });
  };
}

function injectableDef<T>(token: ProviderToken<T>): InjectableDef<T> | null {
  if (token instanceof InjectionToken) return token.def;
  return typeof token === 'function' && Object.hasOwn(token, INJECTABLE_DEF)
    ? ((token as unknown as Record<symbol, InjectableDef<T>>)[INJECTABLE_DEF] ?? null)
    : null;
}

/** A readable name for a token, as used in error messages. */
export function tokenName(token: unknown): string {
  if (token instanceof InjectionToken) return token.toString();
  if (typeof token === 'function') return token.name || '(anonymous class)';
  return String(token);
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

interface ProviderBase<T> {
  provide: ProviderToken<T>;
  /** Collect every multi provider of this token (in one injector) into an array. */
  multi?: boolean;
}
const FORWARD_REF = Symbol('forwardRef');

/**
 * Refers to a class that isn't defined yet, e.g. in a decorator of that
 * class itself: `{ provide: TOKEN, useExisting: forwardRef(() => MyDirective) }`.
 * Resolved when the provider is first used.
 */
export function forwardRef<T>(fn: () => T): T {
  const ref = (() => fn()) as unknown as T & { [FORWARD_REF]: true };
  Object.defineProperty(ref, FORWARD_REF, { value: true });
  return ref;
}

/** The target of a {@link forwardRef}, or `value` itself. */
export function resolveForwardRef<T>(value: T): T {
  return typeof value === 'function' && FORWARD_REF in value ? (value as () => T)() : value;
}

/** Provides `token` as an instance of `useClass`, created on first request. */
export interface ClassProvider<T = unknown> extends ProviderBase<T> {
  useClass: Type<T>;
}
/** Provides `token` as the given `useValue`. */
export interface ValueProvider<T = unknown> extends ProviderBase<T> {
  useValue: T;
}
/**
 * Provides `token` as the return value of `useFactory`, called on first request.
 * The factory runs in the injector's injection context.
 */
export interface FactoryProvider<T = unknown> extends ProviderBase<T> {
  useFactory: (...deps: never[]) => T;
  /** Tokens resolved and passed as factory arguments. `inject()` also works inside. */
  deps?: readonly ProviderToken<unknown>[];
}
/** Provides `token` as an alias of another token, `useExisting`. */
export interface ExistingProvider<T = unknown> extends ProviderBase<T> {
  useExisting: ProviderToken<T>;
}
/** A provider: a class (provided as itself), a provider object, or a nested array of providers. */
export type Provider =
  Type | ClassProvider | ValueProvider | FactoryProvider | ExistingProvider | readonly Provider[];

// ---------------------------------------------------------------------------
// Injection context
// ---------------------------------------------------------------------------

/** Options for `inject()` and `Injector.get()`. */
export interface InjectOptions {
  /** Return `null` instead of throwing when nothing provides the token. */
  optional?: boolean;
  /** Only look in the requesting injector. */
  self?: boolean;
  /** Start looking in the parent injector. */
  skipSelf?: boolean;
  /** Stop at the nearest component (node) injector; never consult environment injectors. */
  host?: boolean;
}

let currentInjector: Injector | null = null;
/** Tokens being resolved right now, for cycle and "no provider" messages. */
const resolving: unknown[] = [];

/** Runs `fn` with `injector` as the injection context, so `inject()` works inside. */
export function runInInjectionContext<T>(injector: Injector, fn: () => T): T {
  const prev = currentInjector;
  currentInjector = injector;
  try {
    return fn();
  } finally {
    currentInjector = prev;
  }
}

/** The injector of the current injection context, or `null`. */
export function getCurrentInjector(): Injector | null {
  return currentInjector;
}

/**
 * Obtains a dependency from the current injection context: a field
 * initializer or constructor of a component or service, a provider
 * factory, or code run with `runInInjectionContext`.
 */
export function inject<T>(
  token: ProviderToken<T>,
  options: InjectOptions & { optional: true },
): T | null;
export function inject<T>(token: ProviderToken<T>, options?: InjectOptions): T;
export function inject<T>(token: ProviderToken<T>, options: InjectOptions = {}): T | null {
  if (currentInjector === null) {
    throw new Error(
      `LIPI-DI003: inject(${tokenName(token)}) must be called from an injection context: a field initializer or constructor of a component or service, a provider factory, or a function passed to runInInjectionContext().`,
    );
  }
  return currentInjector.get(token, options);
}

// ---------------------------------------------------------------------------
// Injector
// ---------------------------------------------------------------------------

const CREATING = Symbol('creating');
const NOT_FOUND = Symbol('not found');

interface ProviderRecord {
  factory: (() => unknown) | null;
  /**
   * True when destroying the injector destroys the value: class and factory
   * providers, and `useValue` in environment injectors. False for `useValue`
   * in node injectors and for `useExisting` aliases (the value belongs to
   * another record).
   */
  owned: boolean;
  value: unknown;
  multi: boolean;
  multiFactories: MultiFactory[] | null;
}

interface MultiFactory {
  readonly create: () => unknown;
  readonly owned: boolean;
}

/** Options for the `Injector` constructor. */
export interface InjectorOptions {
  /** Used in error messages, e.g. the component name. */
  name?: string;
  /** `node` injectors belong to components; `environment` ones to the app. */
  kind?: 'environment' | 'node';
  /** The root injector creates `providedIn: 'root'` services. */
  isRoot?: boolean;
  /**
   * Node injectors only: the environment injector to continue with once the
   * lookup leaves the node injectors. Without it, the lookup continues with
   * the parent chain's own environment injector. The router uses this so a
   * routed component sees its component tree first and then its route's
   * providers.
   */
  environment?: Injector;
  /**
   * Node injectors only: this injector and its parent count as one level for
   * `self`, `skipSelf` and `host`. Directive instances use it, so their
   * element's injector is "self", as in Angular.
   */
  mergeWithParent?: boolean;
}

/** Lets code register cleanup for when its injector (or component) is destroyed. */
export abstract class DestroyRef {
  /** Registers `callback`; returns a function that unregisters it. */
  abstract onDestroy(callback: () => void): () => void;
  abstract readonly destroyed: boolean;
}

/**
 * A container of providers that resolves tokens, falling back to its parent injectors.
 * Values are created lazily on first request and cached per injector; `destroy()` disposes them.
 */
export class Injector {
  readonly parent: Injector | null;
  readonly name: string;
  readonly kind: 'environment' | 'node';
  readonly isRoot: boolean;
  /** See {@link InjectorOptions.environment}. */
  readonly environment: Injector | null;
  /** See {@link InjectorOptions.mergeWithParent}. */
  readonly mergeWithParent: boolean;
  private records: Map<unknown, ProviderRecord> | null = null;
  /** Instances created by this injector, in creation order (for ngOnDestroy). */
  private readonly created: unknown[] = [];
  private destroyCallbacks: (() => void)[] = [];
  private destroyedFlag = false;
  private destroyRef: DestroyRef | null = null;

  constructor(
    providers: readonly Provider[],
    parent: Injector | null,
    options: InjectorOptions = {},
  ) {
    this.parent = parent;
    this.name = options.name ?? (options.isRoot ? 'root' : 'injector');
    this.kind = options.kind ?? 'environment';
    this.isRoot = options.isRoot ?? false;
    if (options.environment !== undefined && this.kind !== 'node') {
      throw new Error(
        `LIPI-DI008: Only node injectors can name an environment injector ('${this.name}' is an environment injector).`,
      );
    }
    this.environment = options.environment ?? null;
    this.mergeWithParent = options.mergeWithParent === true && this.kind === 'node';
    for (const p of flatten(providers)) this.register(p);
  }

  get destroyed(): boolean {
    return this.destroyedFlag;
  }

  private register(provider: Provider): void {
    if (typeof provider === 'function') {
      this.addRecord(
        provider,
        () => runInInjectionContext(this, () => new provider()),
        false,
        provider,
        true,
      );
      return;
    }
    // Validated at runtime too: JavaScript callers get no type checking.
    const raw: unknown = provider;
    if (
      typeof raw !== 'object' ||
      raw === null ||
      !('provide' in raw) ||
      raw.provide === undefined
    ) {
      throw new Error(
        `LIPI-DI005: Invalid provider ${describeProvider(provider)}: expected a class or an object with 'provide'.`,
      );
    }
    const p = raw as Partial<ClassProvider & ValueProvider & FactoryProvider & ExistingProvider>;
    const token = p.provide;
    let factory: () => unknown;
    if ('useValue' in p) {
      const value = p.useValue;
      factory = () => value;
    } else if (p.useClass !== undefined) {
      const cls = p.useClass;
      factory = () => new (resolveForwardRef(cls))();
    } else if (p.useFactory !== undefined) {
      const fn = p.useFactory as (...args: unknown[]) => unknown;
      const deps = p.deps ?? [];
      factory = () => fn(...deps.map((d) => this.get(d)));
    } else if (p.useExisting !== undefined) {
      const existing = p.useExisting;
      factory = () => this.get(resolveForwardRef(existing));
    } else {
      throw new Error(
        `LIPI-DI005: Provider for ${tokenName(token)} needs one of useClass, useValue, useFactory or useExisting.`,
      );
    }
    const inContext = (): unknown => runInInjectionContext(this, factory);
    // As in Angular: environment injectors also destroy `useValue` objects;
    // a component's (node) injector doesn't, since such an object is often shared.
    const owned =
      p.useClass !== undefined ||
      p.useFactory !== undefined ||
      ('useValue' in p && this.kind === 'environment');
    this.addRecord(token, inContext, p.multi === true, token, owned);
  }

  private addRecord(
    token: unknown,
    factory: () => unknown,
    multi: boolean,
    label: unknown,
    owned: boolean,
  ): void {
    this.records ??= new Map();
    const existing = this.records.get(token);
    if (existing && existing.multi !== multi) {
      throw new Error(
        `LIPI-DI006: ${tokenName(label)} is provided both with and without 'multi: true' in ${this.name}.`,
      );
    }
    if (multi) {
      if (existing) (existing.multiFactories as MultiFactory[]).push({ create: factory, owned });
      else
        this.records.set(token, {
          factory: null,
          owned: false,
          value: NOT_FOUND,
          multi: true,
          multiFactories: [{ create: factory, owned }],
        });
    } else {
      // Later providers override earlier ones (e.g. test overrides).
      this.records.set(token, {
        factory,
        owned,
        value: NOT_FOUND,
        multi: false,
        multiFactories: null,
      });
    }
  }

  /**
   * @internal Registers an existing value for `token` in this injector (not
   * owned: it is not destroyed by the injector). Used by the runtime to make
   * directive instances injectable on their element.
   */
  provideValue(token: unknown, value: unknown): void {
    (this.records ??= new Map()).set(token, {
      factory: null,
      owned: false,
      value,
      multi: false,
      multiFactories: null,
    });
  }

  /**
   * @internal Registers a lazy factory for `token` whose result this injector
   * does not own (it is not destroyed by the injector). Used by the runtime
   * so directives on one element can inject each other in any order.
   */
  provideFactory(token: unknown, factory: () => unknown): void {
    this.addRecord(token, factory, false, token, false);
  }

  /** @internal For devtools: the tokens this injector provides itself. */
  debugTokens(): unknown[] {
    return [...(this.records?.keys() ?? [])];
  }

  /** Resolves `token`. Throws LIPI-DI001 if nothing provides it (unless optional). */
  get<T>(token: ProviderToken<T>, options: InjectOptions & { optional: true }): T | null;
  get<T>(token: ProviderToken<T>, options?: InjectOptions): T;
  get<T>(token: ProviderToken<T>, options: InjectOptions = {}): T | null {
    if (this.destroyedFlag) {
      throw new Error(
        `LIPI-DI004: Cannot resolve ${tokenName(token)}: injector '${this.name}' is destroyed.`,
      );
    }
    let injector: Injector | null = options.skipSelf ? this.parent : this;
    if (options.skipSelf && this.mergeWithParent) injector = injector?.parent ?? null;
    // The nearest node injector's `environment` replaces the chain's own
    // environment injectors.
    let environment: Injector | null = null;
    while (injector !== null) {
      if (options.host && injector.kind !== 'node') break;
      if (environment !== null && injector.kind === 'environment') {
        injector = environment;
        environment = null;
      }
      const value = injector.lookup(token);
      if (value !== NOT_FOUND) return value as T;
      if (options.self || options.host) {
        // A merged injector's parent is part of the same level.
        if (injector === this && this.mergeWithParent && !options.skipSelf) {
          injector = this.parent;
          continue;
        }
        break;
      }
      if (injector.kind === 'node') environment ??= injector.environment;
      injector = injector.parent;
    }
    if (options.optional) return null;
    const path = [...resolving.map(tokenName), tokenName(token)].join(' → ');
    throw new Error(
      `LIPI-DI001: No provider for ${tokenName(token)}${resolving.length > 0 ? ` (${path})` : ''}. Add it to 'providers' of a component or the application, or mark the class @Injectable({ providedIn: 'root' }).`,
    );
  }

  /** Value from this injector only, or NOT_FOUND. */
  private lookup(token: unknown): unknown {
    if (token === Injector) return this;
    if (token === DestroyRef) return this.getDestroyRef();
    let record = this.records?.get(token);
    if (record === undefined) {
      if (!this.isRoot) return NOT_FOUND;
      const def = injectableDef(token as ProviderToken<unknown>);
      if (def === null || def.providedIn !== 'root') return NOT_FOUND;
      record = {
        factory: () => runInInjectionContext(this, def.factory),
        owned: true,
        value: NOT_FOUND,
        multi: false,
        multiFactories: null,
      };
      (this.records ??= new Map()).set(token, record);
    }
    if (record.value === CREATING) {
      const start = resolving.indexOf(token);
      const chain = [...resolving.slice(start === -1 ? 0 : start), token]
        .map(tokenName)
        .join(' → ');
      throw new Error(`LIPI-DI002: Circular dependency: ${chain}.`);
    }
    if (record.value !== NOT_FOUND) return record.value;

    record.value = CREATING;
    resolving.push(token);
    try {
      let value: unknown;
      if (record.multi) {
        const values: unknown[] = [];
        for (const f of record.multiFactories as MultiFactory[]) {
          const item = f.create();
          values.push(item);
          if (f.owned && !this.created.includes(item)) this.created.push(item);
        }
        value = values;
      } else {
        value = (record.factory as () => unknown)();
        if (record.owned && !this.created.includes(value)) this.created.push(value);
      }
      record.value = value;
      return value;
    } catch (error) {
      record.value = NOT_FOUND;
      throw error;
    } finally {
      resolving.pop();
    }
  }

  private getDestroyRef(): DestroyRef {
    return (this.destroyRef ??= new InjectorDestroyRef(this));
  }

  /** @internal Used by DestroyRef. */
  addDestroyCallback(callback: () => void): () => void {
    if (this.destroyedFlag) {
      throw new Error(
        `LIPI-DI004: Cannot register onDestroy: injector '${this.name}' is destroyed.`,
      );
    }
    this.destroyCallbacks.push(callback);
    return () => {
      const i = this.destroyCallbacks.indexOf(callback);
      if (i !== -1) this.destroyCallbacks.splice(i, 1);
    };
  }

  /**
   * Destroys the injector: runs DestroyRef callbacks (newest first), then
   * `ngOnDestroy` of instances it created (newest first). Idempotent. Every
   * callback runs even if one throws; the first error is rethrown.
   */
  destroy(): void {
    if (this.destroyedFlag) return;
    this.destroyedFlag = true;
    const errors: unknown[] = [];
    const run = (fn: () => void): void => {
      try {
        fn();
      } catch (error) {
        errors.push(error);
      }
    };
    for (const cb of this.destroyCallbacks.splice(0).reverse()) run(cb);
    for (const instance of this.created.splice(0).reverse()) {
      const hook = (instance as { ngOnDestroy?: unknown } | null)?.ngOnDestroy;
      if (typeof hook === 'function')
        run(() => {
          (hook as () => void).call(instance);
        });
    }
    this.records = null;
    if (errors.length > 0) throw errors[0];
  }
}

class InjectorDestroyRef extends DestroyRef {
  private readonly injector: Injector;

  constructor(injector: Injector) {
    super();
    this.injector = injector;
  }

  onDestroy(callback: () => void): () => void {
    return this.injector.addDestroyCallback(callback);
  }

  get destroyed(): boolean {
    return this.injector.destroyed;
  }
}

function flatten(providers: readonly Provider[]): Provider[] {
  const out: Provider[] = [];
  const visit = (list: readonly Provider[]): void => {
    for (const p of list) {
      if (Array.isArray(p)) visit(p as readonly Provider[]);
      else out.push(p);
    }
  };
  visit(providers);
  return out;
}

function describeProvider(p: unknown): string {
  try {
    // JSON.stringify returns undefined for functions and symbols.
    const json: unknown = JSON.stringify(p);
    return typeof json === 'string' ? json : String(p);
  } catch {
    return String(p);
  }
}

/** Creates an application-level (environment) injector. */
export function createEnvironmentInjector(
  providers: readonly Provider[],
  parent: Injector | null = null,
  options: Omit<InjectorOptions, 'kind'> = {},
): Injector {
  return new Injector(providers, parent, { ...options, kind: 'environment' });
}

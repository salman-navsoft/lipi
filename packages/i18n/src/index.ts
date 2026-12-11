/**
 * @lipi-js/i18n — translations with a reactive locale.
 *
 * ```ts
 * bootstrapApplication(App, {
 *   providers: [
 *     provideI18n({
 *       locale: 'en',
 *       catalogs: { en: enMessages, hi: () => import('./i18n/hi.json') },
 *     }),
 *   ],
 * });
 * ```
 *
 * ```html
 * <h1>{{ 'home.title' | translate }}</h1>
 * <p>{{ 'cart.items' | translate: { count: items().length } }}</p>
 * ```
 */
import {
  computed,
  inject,
  Injectable,
  InjectionToken,
  PendingTasks,
  Pipe,
  signal,
  type PipeTransform,
  type Provider,
  type Signal,
} from '@lipi-js/core';
import {
  formatMessage,
  MessageSyntaxError,
  parseMessage,
  type MessagePart,
} from './message-format.js';

export {
  formatMessage,
  MessageSyntaxError,
  parseMessage,
  type MessagePart,
} from './message-format.js';

/** Messages by key; nested objects give dotted keys (`{ home: { title } }` → `home.title`). */
export interface Messages {
  readonly [key: string]: string | Messages;
}

/** A catalog, or a loader for it (`() => import('./hi.json')`). */
export type CatalogSource = Messages | (() => Promise<Messages | { readonly default: Messages }>);

/** Options for `provideI18n()`. */
export interface I18nOptions {
  /** The initial locale (a key of `catalogs`). */
  readonly locale: string;
  readonly catalogs: Readonly<Record<string, CatalogSource>>;
  /** Used when a key is missing in the current locale. */
  readonly fallbackLocale?: string;
  /** What to show for a key missing everywhere. Default: the key itself. */
  readonly missing?: (key: string, locale: string) => string;
}

const I18N_OPTIONS = new InjectionToken<I18nOptions>('I18N_OPTIONS');

/** Providers for `I18n` and the `translate` pipe. */
export function provideI18n(options: I18nOptions): Provider[] {
  if (!(options.locale in options.catalogs)) {
    throw new Error(
      `LIPI-I002: No catalog for the initial locale '${options.locale}'. Known locales: ${Object.keys(options.catalogs).join(', ') || 'none'}.`,
    );
  }
  return [{ provide: I18N_OPTIONS, useValue: options }, I18n];
}

/** Flattens nested messages into dotted keys. */
function flatten(
  messages: Messages,
  prefix = '',
  out = new Map<string, string>(),
): Map<string, string> {
  for (const [key, value] of Object.entries(messages)) {
    const full = prefix === '' ? key : `${prefix}.${key}`;
    if (typeof value === 'string') out.set(full, value);
    else flatten(value, full, out);
  }
  return out;
}

interface Catalog {
  readonly messages: ReadonlyMap<string, string>;
  readonly parsed: Map<string, readonly MessagePart[]>;
}

/** The current locale and its messages. Provided by `provideI18n()`. */
@Injectable()
export class I18n {
  private readonly options = inject(I18N_OPTIONS);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly catalogs = signal<ReadonlyMap<string, Catalog>>(new Map());
  private readonly current = signal(this.options.locale);
  private readonly loading = new Map<string, Promise<void>>();
  /** The locale of the latest `setLocale()` call: an older, slower load doesn't override it. */
  private requested: string | null = null;

  /** The current locale. Change it with `setLocale()`. */
  readonly locale: Signal<string> = this.current.asReadonly();
  /** Locales with a catalog. */
  readonly locales: readonly string[] = Object.keys(this.options.catalogs);
  /** True once the current locale's catalog is loaded. */
  readonly ready: Signal<boolean> = computed(() => this.catalogs().has(this.current()));

  constructor() {
    void this.load(this.options.locale);
    const fallback = this.options.fallbackLocale;
    if (fallback !== undefined && fallback !== this.options.locale) void this.load(fallback);
  }

  /**
   * Loads the locale's catalog (if needed), then switches to it. When
   * called again before the load finishes, the latest call wins.
   */
  async setLocale(locale: string): Promise<void> {
    if (!(locale in this.options.catalogs)) {
      throw new Error(
        `LIPI-I002: No catalog for locale '${locale}'. Known locales: ${this.locales.join(', ')}.`,
      );
    }
    this.requested = locale;
    await this.load(locale);
    if (this.requested === locale) this.current.set(locale);
  }

  /** Resolves when the current locale's catalog is loaded. */
  async whenReady(): Promise<void> {
    await this.load(this.current());
  }

  /**
   * The message for `key` in the current locale, formatted with `params`.
   * Reactive: reading it in a template or `computed()` tracks the locale.
   */
  t(key: string, params: Readonly<Record<string, unknown>> = {}): string {
    const locale = this.current();
    const catalogs = this.catalogs();
    for (const candidate of [locale, this.options.fallbackLocale]) {
      if (candidate === undefined) continue;
      const catalog = catalogs.get(candidate);
      const parts = catalog ? this.parsed(catalog, key, candidate) : null;
      if (parts !== null) return formatMessage(parts, candidate, params);
    }
    return this.options.missing?.(key, locale) ?? key;
  }

  /** Whether `key` exists in the current (or fallback) locale. */
  has(key: string): boolean {
    const catalogs = this.catalogs();
    return [this.current(), this.options.fallbackLocale].some(
      (l) => l !== undefined && (catalogs.get(l)?.messages.has(key) ?? false),
    );
  }

  private parsed(catalog: Catalog, key: string, locale: string): readonly MessagePart[] | null {
    const cached = catalog.parsed.get(key);
    if (cached) return cached;
    const source = catalog.messages.get(key);
    if (source === undefined) return null;
    try {
      const parts = parseMessage(source);
      catalog.parsed.set(key, parts);
      return parts;
    } catch (error) {
      if (error instanceof MessageSyntaxError) {
        throw new Error(`LIPI-I001: Invalid message '${key}' (${locale}): ${error.message}.`, {
          cause: error,
        });
      }
      throw error;
    }
  }

  private load(locale: string): Promise<void> {
    let pending = this.loading.get(locale);
    if (pending) return pending;
    const source = this.options.catalogs[locale] as CatalogSource;
    const store = (messages: Messages): void => {
      const next = new Map(this.catalogs());
      next.set(locale, { messages: flatten(messages), parsed: new Map() });
      this.catalogs.set(next);
    };
    if (typeof source !== 'function') {
      store(source);
      pending = Promise.resolve();
    } else {
      pending = this.pendingTasks.run(async () => {
        const loaded = await source();
        store('default' in loaded && typeof loaded.default === 'object' ? loaded.default : loaded);
      });
      pending.catch(() => this.loading.delete(locale));
    }
    this.loading.set(locale, pending);
    return pending;
  }
}

/**
 * `{{ 'key' | translate }}`, `{{ 'key' | translate: { count: n } }}`.
 * Impure, so it follows the current locale.
 */
@Pipe({ name: 'translate', pure: false })
export class TranslatePipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(key: string, params?: Readonly<Record<string, unknown>>): string {
    return this.i18n.t(key, params);
  }
}

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

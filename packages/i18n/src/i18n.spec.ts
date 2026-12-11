import { describe, expect, it } from 'vitest';
import { computed, createEnvironmentInjector, PendingTasks } from '@lipi-js/core';
import { I18n, provideI18n, type I18nOptions } from './index.js';

const setup = (options: I18nOptions) => {
  const injector = createEnvironmentInjector([provideI18n(options)], null, { isRoot: true });
  return { injector, i18n: injector.get(I18n) };
};

describe('I18n', () => {
  it('translates nested and dotted keys, with parameters', () => {
    const { i18n } = setup({
      locale: 'en',
      catalogs: {
        en: {
          home: { title: 'Welcome, {name}' },
          'cart.items': '{n, plural, one {# item} other {# items}}',
        },
      },
    });
    expect(i18n.t('home.title', { name: 'Ada' })).toBe('Welcome, Ada');
    expect(i18n.t('cart.items', { n: 3 })).toBe('3 items');
    expect(i18n.has('home.title')).toBe(true);
    expect(i18n.ready()).toBe(true);
  });

  it('switches locales reactively, loading lazy catalogs (as pending tasks)', async () => {
    const { i18n, injector } = setup({
      locale: 'en',
      catalogs: {
        en: { hello: 'Hello' },
        hi: () => Promise.resolve({ default: { hello: 'नमस्ते' } }),
      },
    });
    const greeting = computed(() => i18n.t('hello'));
    expect(greeting()).toBe('Hello');
    const switching = i18n.setLocale('hi');
    expect(injector.get(PendingTasks).hasPending()).toBe(true);
    await switching;
    expect(i18n.locale()).toBe('hi');
    expect(greeting()).toBe('नमस्ते');
    expect(i18n.locales).toEqual(['en', 'hi']);
    await expect(i18n.setLocale('fr')).rejects.toThrow(/LIPI-I002: No catalog for locale 'fr'/);
  });

  it('keeps the latest setLocale() choice when an earlier load finishes later', async () => {
    let finishHi: () => void = () => undefined;
    const { i18n } = setup({
      locale: 'en',
      catalogs: {
        en: { hello: 'Hello' },
        hi: () =>
          new Promise((resolve) => {
            finishHi = () => {
              resolve({ default: { hello: 'नमस्ते' } });
            };
          }),
        fr: () => Promise.resolve({ default: { hello: 'Bonjour' } }),
      },
    });
    const slow = i18n.setLocale('hi');
    await i18n.setLocale('fr');
    expect(i18n.locale()).toBe('fr');
    finishHi();
    await slow;
    expect(i18n.locale()).toBe('fr');
    expect(i18n.t('hello')).toBe('Bonjour');
  });

  it('uses the fallback locale, then the missing handler (default: the key)', async () => {
    const { i18n } = setup({
      locale: 'de',
      fallbackLocale: 'en',
      catalogs: { de: { only: 'nur' }, en: { shared: 'shared', only: 'only' } },
    });
    await i18n.whenReady();
    expect(i18n.t('only')).toBe('nur');
    expect(i18n.t('shared')).toBe('shared');
    expect(i18n.t('nope')).toBe('nope');
    const custom = setup({
      locale: 'en',
      catalogs: { en: {} },
      missing: (k, l) => `[${l}:${k}]`,
    }).i18n;
    expect(custom.t('x')).toBe('[en:x]');
  });

  it('reports invalid messages and unknown initial locales', () => {
    const { i18n } = setup({ locale: 'en', catalogs: { en: { bad: '{n, plural, one {x}}' } } });
    expect(() => i18n.t('bad')).toThrow(/LIPI-I001: Invalid message 'bad' \(en\)/);
    expect(() => provideI18n({ locale: 'xx', catalogs: {} })).toThrow(/LIPI-I002/);
  });

  it('shows keys until a lazy initial catalog loads, and retries failed loads', async () => {
    let attempts = 0;
    const { i18n } = setup({
      locale: 'en',
      catalogs: {
        en: () => {
          attempts++;
          return attempts === 1
            ? Promise.reject(new Error('offline'))
            : Promise.resolve({ hi: 'Hi' });
        },
      },
    });
    expect(i18n.t('hi')).toBe('hi');
    await expect(i18n.whenReady()).rejects.toThrow('offline');
    await i18n.whenReady();
    expect(i18n.t('hi')).toBe('Hi');
  });
});

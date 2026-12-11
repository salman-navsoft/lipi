// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { provideI18n, type I18nOptions } from '@lipi-js/i18n';
import { renderApplication } from '@lipi-js/platform-server';
import { cleanup, render } from '@lipi-js/testing';
import { I18nComponent } from './fixtures/i18n.js';

afterEach(cleanup);

const options: I18nOptions = {
  locale: 'en',
  catalogs: {
    en: { title: 'Shop', items: '{n, plural, one {# item} other {# items}}' },
    hi: () => Promise.resolve({ title: 'दुकान', items: '{n, plural, one {# वस्तु} other {# वस्तुएँ}}' }),
  },
};

describe('translate pipe', () => {
  it('follows parameters and the locale', async () => {
    const fixture = render(I18nComponent, { providers: [provideI18n(options)] });
    expect([fixture.text('h1'), fixture.text('p')]).toEqual(['Shop', '1 item']);
    fixture.instance.count.set(3);
    expect(fixture.text('p')).toBe('3 items');
    await fixture.instance.i18n.setLocale('hi');
    expect([fixture.text('h1'), fixture.text('p')]).toEqual(['दुकान', '3 वस्तुएँ']);
  });

  it('server rendering waits for a lazily loaded catalog', async () => {
    const { html } = await renderApplication(I18nComponent, {
      url: '/',
      document: '<html><body><x-i18n></x-i18n></body></html>',
      providers: [provideI18n({ ...options, locale: 'hi' })],
    });
    expect(html).toMatch(/<h1[^>]*>दुकान<\/h1>/);
    expect(html).toMatch(/<p[^>]*>1 वस्तु<\/p>/);
  });
});

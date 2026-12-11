import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { bootstrapApplication, type ApplicationRef } from '@lipi-js/platform-browser';
import { Router } from '@lipi-js/router';
import { AppComponent } from './app.component.js';
import { appProviders } from './app.config.js';
import { AuthService } from './auth.service.js';

/** The real History API (path URLs) inside the test iframe. */
let app: ApplicationRef<AppComponent>;
let router: Router;
let original: string;

async function start(url: string): Promise<void> {
  history.replaceState(null, '', url);
  document.body.innerHTML = '<app-root></app-root>';
  app = bootstrapApplication(AppComponent, { providers: appProviders() });
  router = app.injector.get(Router);
  await expect.poll(() => router.navigated()).toBe(true);
}

const heading = () => page.getByRole('heading', { level: 1 });

beforeEach(() => {
  original = location.href;
});

afterEach(() => {
  app.injector.get(AuthService).logOut();
  app.destroy();
  document.body.innerHTML = '';
  history.replaceState(null, '', original);
});

describe('router example (real browser)', () => {
  it('navigates with links and updates the address bar and active link', async () => {
    await start('/');
    await expect.element(heading()).toHaveTextContent('Home');
    await page.getByRole('link', { name: 'Users' }).click();
    await expect.element(heading()).toHaveTextContent('Users');
    expect(location.pathname).toBe('/users');
    await expect
      .element(page.getByRole('link', { name: 'Users' }))
      .toHaveAttribute('aria-current', 'page');
    await expect
      .element(page.getByRole('link', { name: 'Home' }))
      .not.toHaveAttribute('aria-current');
  });

  it('renders nested routes with resolved data and reuses the detail component', async () => {
    await start('/users/1');
    await expect.element(page.getByRole('heading', { name: 'Ada Lovelace' })).toBeVisible();
    const detail = document.querySelector('app-user-detail');
    await page.getByRole('link', { name: 'Next user' }).click();
    await expect.element(page.getByRole('heading', { name: 'Grace Hopper' })).toBeVisible();
    expect(location.pathname).toBe('/users/2');
    expect(document.querySelector('app-user-detail')).toBe(detail);
    await page.getByRole('link', { name: 'Close' }).click();
    await expect.poll(() => document.querySelector('app-user-detail')).toBeNull();
    expect(location.pathname).toBe('/users');
  });

  it('follows the browser back and forward buttons', async () => {
    await start('/');
    await page.getByRole('link', { name: 'Users' }).click();
    await expect.element(heading()).toHaveTextContent('Users');
    await page.getByRole('link', { name: 'Alan Turing' }).click();
    await expect.element(page.getByRole('heading', { name: 'Alan Turing' })).toBeVisible();

    history.back();
    await expect.poll(() => location.pathname).toBe('/users');
    await expect.poll(() => document.querySelector('app-user-detail')).toBeNull();
    history.back();
    await expect.element(heading()).toHaveTextContent('Home');
    history.forward();
    await expect.element(heading()).toHaveTextContent('Users');
    expect(location.pathname).toBe('/users');
  });

  it('loads the about page chunk only when it is first visited', async () => {
    await start('/');
    const flag = globalThis as { __lipiAboutLoaded?: boolean };
    expect(flag.__lipiAboutLoaded).toBeUndefined();
    await page.getByRole('link', { name: 'About' }).click();
    await expect.element(heading()).toHaveTextContent('About');
    expect(flag.__lipiAboutLoaded).toBe(true);
  });

  it('guards the admin page and returns there after signing in', async () => {
    await start('/');
    const entries = history.length;
    await page.getByRole('link', { name: 'Admin' }).click();
    await expect.element(heading()).toHaveTextContent('Sign in');
    expect(location.pathname + location.search).toBe('/login?next=/admin');
    expect(history.length).toBe(entries + 1); // the blocked URL was not added
    await userEvent.fill(page.getByRole('textbox', { name: 'Name' }), 'Grace');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect.element(page.getByText('Welcome, Grace.')).toBeVisible();
    expect(location.pathname).toBe('/admin');
  });

  it('redirects old URLs and shows a not-found page', async () => {
    await start('/people/3');
    await expect.element(page.getByRole('heading', { name: 'Alan Turing' })).toBeVisible();
    expect(location.pathname).toBe('/users/3');
    await router.navigateByUrl('/missing/page');
    await expect.element(heading()).toHaveTextContent('Not found');
    await expect.element(page.getByText('Nothing at /missing/page.')).toBeVisible();
  });
});

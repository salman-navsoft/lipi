/**
 * Hydration in a real browser: the page is rendered on the server (by the
 * test server's lipiSsr plugin, under /__ssr), loaded into the document,
 * then hydrated.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { provideClientHydration } from '@lipi-js/hydration';
import { bootstrapApplication, type ApplicationRef } from '@lipi-js/platform-browser';
import { appProviders } from './app.config.js';
import { AppComponent } from './app.component.js';

let app: ApplicationRef<AppComponent> | null = null;
let original: string;

beforeEach(() => {
  original = location.href;
});

afterEach(() => {
  app?.destroy();
  app = null;
  document.body.innerHTML = '';
  history.replaceState(null, '', original);
});

const served = async (): Promise<number> =>
  ((await (await fetch('/api/stats')).json()) as { served: number }).served;

/** Renders `path` on the server and loads it into the page, as a browser would show it. */
async function loadServerPage(path: string): Promise<{ status: number }> {
  const res = await fetch(`/__ssr${path}`);
  const html = await res.text();
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  for (const style of parsed.head.querySelectorAll('style[data-lipi-style]'))
    document.head.append(style);
  // The page's own module script must not run here: the test bootstraps instead.
  for (const script of parsed.body.querySelectorAll('script[src]')) script.remove();
  document.body.innerHTML = parsed.body.innerHTML;
  history.replaceState(null, '', path);
  return { status: res.status };
}

function hydrate(): ApplicationRef<AppComponent> {
  app = bootstrapApplication(AppComponent, {
    target: 'app-root',
    providers: [...appProviders(), provideClientHydration()],
  });
  return app;
}

describe('SSR example (real browser)', () => {
  it('hydrates a data page without refetching or re-creating its DOM', async () => {
    expect((await loadServerPage('/users')).status).toBe(200);
    const list = document.querySelector('ul[aria-label="Users"]');
    const links = [...document.querySelectorAll('ul a')];
    expect(links.map((a) => a.textContent)).toEqual([
      'Ada Lovelace',
      'Grace Hopper',
      'Alan Turing',
    ]);
    const before = await served();
    const ref = hydrate();
    expect(document.querySelector('[role="status"]')).toBeNull(); // never showed "Loading…"
    await ref.whenStable();
    expect(await served()).toBe(before);
    expect(document.querySelector('ul[aria-label="Users"]')).toBe(list);
    expect([...document.querySelectorAll('ul a')]).toEqual(links);
    expect(document.body.innerHTML).not.toMatch(/lipi:|\slipi-h=/);
    expect(document.querySelectorAll('app-users')).toHaveLength(1);

    // Client navigation works after hydration (and fetches as usual).
    await page.getByRole('link', { name: 'Grace Hopper' }).click();
    await expect.element(page.getByRole('heading', { name: 'Grace Hopper' })).toBeVisible();
    expect(location.pathname).toBe('/users/2');
    expect(await served()).toBe(before + 1);
  });

  it('hydrates an interactive page: listeners attach to the server nodes', async () => {
    await loadServerPage('/');
    const button = document.querySelector('app-home button');
    expect(button?.textContent).toBe('Clicked 0 times');
    const ref = hydrate();
    await ref.whenStable();
    expect(document.querySelector('app-home button')).toBe(button);
    await page.getByRole('button', { name: 'Clicked 0 times' }).click();
    await expect.element(page.getByRole('button', { name: 'Clicked 1 times' })).toBeVisible();
    expect(document.querySelector('app-home button')).toBe(button);
  });

  it('renders 404 and redirect statuses on the server', async () => {
    expect((await fetch('/__ssr/nowhere')).status).toBe(404);
    expect((await fetch('/__ssr/users/99')).status).toBe(404);
    const moved = await fetch('/__ssr/people/3', { redirect: 'manual' });
    expect(moved.type === 'opaqueredirect' || moved.status === 302).toBe(true);
  });
});

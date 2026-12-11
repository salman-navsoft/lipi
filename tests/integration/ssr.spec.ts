// @vitest-environment jsdom
/**
 * Server rendering (@lipi-js/platform-server) and client hydration
 * (@lipi-js/hydration) of compiled templates. The server renders with its own
 * DOM; the browser side runs in jsdom.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PendingTasks } from '@lipi-js/core';
import { HTTP_FETCH, provideHttpClient, withHttpTransferCache } from '@lipi-js/http';
import { provideClientHydration } from '@lipi-js/hydration';
import { bootstrapApplication, type ApplicationRef } from '@lipi-js/platform-browser';
import { renderApplication } from '@lipi-js/platform-server';
import { MemoryHistory, provideRouter } from '@lipi-js/router';
import { createComponent } from '@lipi-js/runtime';
import { DataApp, FlatRoutedApp, RoutedApp, routes, SsrApp } from './fixtures/ssr.js';

const SHELL = (tag: string) =>
  `<!doctype html><html><head><title>t</title></head><body><${tag}>Loading…</${tag}></body></html>`;

let apps: ApplicationRef<object>[] = [];
afterEach(() => {
  for (const a of apps) a.destroy();
  apps = [];
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

/** Loads server HTML into the jsdom document, as the browser would. */
function load(html: string): void {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.head.innerHTML = parsed.head.innerHTML;
  document.body.innerHTML = parsed.body.innerHTML;
}

/** Host markup without hydration markers, for comparing server and client output. */
function clean(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  const walk = (n: Node): void => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 8 && /^lipi:|^$/.test((c as Comment).data)) c.remove();
      else walk(c);
    }
    if (n.nodeType === 1) {
      (n as Element).removeAttribute('lipi-h');
      (n as Element).removeAttribute('lipi-p');
    }
  };
  walk(copy);
  return copy.innerHTML.replace(/<!---->/g, '');
}

const allNodes = (root: Node): Node[] => {
  const out: Node[] = [];
  const walk = (n: Node): void => {
    for (const c of n.childNodes) {
      out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out;
};

describe('renderApplication', () => {
  it('renders the same markup as the browser, plus hydration markers', async () => {
    const { html, status } = await renderApplication(SsrApp, {
      url: '/',
      document: SHELL('ssr-app'),
    });
    expect(status).toBe(200);
    expect(html).toMatch(/^<!DOCTYPE html><html><head><title>t<\/title><style data-lipi-style=/);
    expect(html).toMatch(/<ssr-app lipi-h=""[^>]*>/);
    expect(html).toMatch(/<!--lipi:v\d+--><p id="shown"/);
    expect(html).toMatch(/<!--lipi:v\d+--><li [^>]*> a /); // @for rows with markers
    expect(html).toContain('lipi-p="');
    expect(html).not.toContain('Loading…');

    load(html);
    const server = clean(document.querySelector('ssr-app') as Element);
    document.body.innerHTML = '';
    const client = createComponent(SsrApp);
    document.body.appendChild(client.hostElement);
    expect(server).toBe(clean(client.hostElement));
    client.destroy();
  });

  it('keeps concurrent renders apart', async () => {
    const [a, b] = await Promise.all([
      renderApplication(SsrApp, { url: '/', document: SHELL('ssr-app'), inputs: {} }),
      renderApplication(RoutedApp, {
        url: '/users/9',
        document: SHELL('ssr-shell'),
        providers: [provideRouter(routes)],
      }),
    ]);
    expect(a.html).toContain('Server rendered');
    expect(a.html).not.toContain('User 9');
    expect(b.html).toContain('User 9');
    expect(b.html).not.toContain('Server rendered');
  });

  it('renders routes, with 404 and redirect statuses', async () => {
    const render = (url: string) =>
      renderApplication(RoutedApp, {
        url,
        document: SHELL('ssr-shell'),
        providers: [provideRouter(routes)],
      });
    const user = await render('/users/3');
    expect(user.status).toBe(200);
    expect(user.html).toMatch(
      /<\/router-outlet><ssr-user lipi-h=""[^>]*><p id="user"[^>]*>User 3<\/p><\/ssr-user><footer/,
    );
    expect(user.html).toContain('href="/users/7"');
    const absolute = await render('https://example.test/users/8?x=1');
    expect(absolute.status).toBe(200);
    expect(absolute.html).toMatch(/User 8/);
    expect((await render('/nope')).status).toBe(404);
    const moved = await render('/people/5');
    expect(moved.status).toBe(302);
    expect(moved.headers).toEqual({ Location: '/users/5' });
    expect((await render('/lazy')).html).toMatch(/User <\/p>/);
  });

  it('waits for HTTP data and transfers it to the page', async () => {
    const fetchFn = vi.fn(() =>
      Promise.resolve(
        new Response('["Write SSR","Hydrate it"]', {
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    const { html } = await renderApplication(DataApp, {
      url: '/',
      document: SHELL('ssr-data'),
      providers: [
        provideHttpClient(withHttpTransferCache()),
        { provide: HTTP_FETCH, useValue: fetchFn },
      ],
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(html).toMatch(/<li [^>]*>Write SSR<\/li>/);
    expect(html).toContain('<!--lipi:t-->'); // the empty text before a leading block anchor
    expect(html).not.toContain('Loading');
    expect(html).toMatch(
      /<script id="lipi-state" type="application\/json">\{"lipi-http:GET:json:\/api\/todos":\{"b":\["Write SSR","Hydrate it"\]/,
    );
  });

  it('reports a missing host and pending work that never ends', async () => {
    await expect(
      renderApplication(SsrApp, { url: '/', document: '<html><body></body></html>' }),
    ).rejects.toThrow(/LIPI-S010: The page has no element matching 'ssr-app'/);
    await expect(
      renderApplication(DataApp, {
        url: '/',
        document: SHELL('ssr-data'),
        timeout: 50,
        providers: [
          provideHttpClient(),
          { provide: HTTP_FETCH, useValue: () => new Promise(() => undefined) },
        ],
      }),
    ).rejects.toThrow(/LIPI-S011: '\/' did not finish rendering within 50 ms/);
  });
});

describe('hydration', () => {
  it('reuses every server node, attaches listeners, then removes the markers', async () => {
    const { html } = await renderApplication(SsrApp, { url: '/', document: SHELL('ssr-app') });
    load(html);
    const host = document.querySelector('ssr-app') as Element;
    const before = allNodes(host).filter((n) => n.nodeType !== 8);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const app = bootstrapApplication(SsrApp, {
      target: host,
      providers: [provideClientHydration()],
    });
    apps.push(app);
    await app.whenStable();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    const after = allNodes(host).filter((n) => n.nodeType !== 8);
    // Same nodes, in place (empty text nodes came from lipi:t markers).
    expect(after.filter((n) => n.nodeType === 1)).toEqual(before.filter((n) => n.nodeType === 1));
    expect(document.querySelectorAll('style[data-lipi-style]')).toHaveLength(1);
    expect(host.innerHTML).not.toMatch(/lipi:|\slipi-h=|\slipi-p=/);

    // It is live: listeners and bindings work on the server's nodes.
    const button = document.getElementById('inc') as HTMLButtonElement;
    const shown = document.getElementById('shown');
    button.click();
    expect(button.textContent).toBe('2');
    expect(document.getElementById('shown')).toBe(shown);
    expect(shown?.textContent).toBe('shown 2');
    expect(document.querySelector('#card [title]')?.textContent).toBe('Card 2');
    app.component.instance.show.set(false);
    expect(document.getElementById('hidden')?.textContent).toBe('hidden');
    expect(document.querySelector('#ngif b')).toBeNull();
    app.component.instance.items.set(['c', 'a']);
    expect([...document.querySelectorAll('#list > li')].map((li) => li.textContent.trim())).toEqual(
      ['c', 'a'],
    );
  });

  it('falls back to a client render where the server HTML does not match', async () => {
    const { html } = await renderApplication(SsrApp, { url: '/', document: SHELL('ssr-app') });
    // Corrupt the @if view: a <div> where the template has a <p>.
    const corrupted = html.replace(
      /<p id="shown"([^>]*)>shown 1<\/p>/,
      '<div id="shown"$1>shown 1</div>',
    );
    expect(corrupted).not.toBe(html);
    load(corrupted);
    const title = document.getElementById('title');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const app = bootstrapApplication(SsrApp, {
      target: 'ssr-app',
      providers: [provideClientHydration()],
    });
    apps.push(app);
    await app.whenStable();
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /^LIPI-R201: Hydration mismatch in A block branch: expected <p>, found <div>/,
      ),
    );
    warn.mockRestore();
    expect(document.getElementById('shown')?.tagName).toBe('P');
    expect(document.querySelectorAll('#shown')).toHaveLength(1);
    expect(document.getElementById('title')).toBe(title); // the rest was still reused
    const reference = createComponent(SsrApp);
    expect(clean(document.querySelector('ssr-app') as Element)).toBe(clean(reference.hostElement));
    reference.destroy();
  });

  it('renders normally when the page was not server-rendered', () => {
    document.body.innerHTML = '<ssr-app>Loading…</ssr-app>';
    const app = bootstrapApplication(SsrApp, { providers: [provideClientHydration()] });
    apps.push(app);
    expect(document.getElementById('title')?.textContent).toBe('Server rendered');
    expect(document.body.textContent).not.toContain('Loading…');
  });

  it('claims routed components after the client navigation', async () => {
    const { html } = await renderApplication(RoutedApp, {
      url: '/users/4',
      document: SHELL('ssr-shell'),
      providers: [provideRouter(routes)],
    });
    load(html);
    const userHost = document.querySelector('ssr-user');
    const paragraph = document.getElementById('user');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const app = bootstrapApplication(RoutedApp, {
      target: 'ssr-shell',
      providers: [
        provideClientHydration(),
        provideRouter(routes, { history: new MemoryHistory('/users/4') }),
      ],
    });
    apps.push(app);
    await app.whenStable();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    expect(document.querySelector('ssr-user')).toBe(userHost);
    expect(document.getElementById('user')).toBe(paragraph);
    expect(document.querySelector('main ssr-user + footer')).not.toBeNull();
    expect(document.querySelectorAll('ssr-user')).toHaveLength(1);
    expect(document.body.innerHTML).not.toMatch(/\slipi-h=/);
  });

  it('claims a routed component after a top-level outlet that is followed by more content', async () => {
    const { html } = await renderApplication(FlatRoutedApp, {
      url: '/users/5',
      document: SHELL('ssr-flat'),
      providers: [provideRouter(routes)],
    });
    load(html);
    const userHost = document.querySelector('ssr-user');
    const after = document.getElementById('after');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const app = bootstrapApplication(FlatRoutedApp, {
      target: 'ssr-flat',
      providers: [
        provideClientHydration(),
        provideRouter(routes, { history: new MemoryHistory('/users/5') }),
      ],
    });
    apps.push(app);
    await app.whenStable();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    expect(document.querySelector('ssr-user')).toBe(userHost);
    expect(document.getElementById('after')).toBe(after);
    expect(
      [...(document.querySelector('ssr-flat')?.children ?? [])].map((e) => e.localName),
    ).toEqual(['router-outlet', 'ssr-user', 'p']);
  });

  it('removes server content of a route the client does not render', async () => {
    const { html } = await renderApplication(RoutedApp, {
      url: '/users/4',
      document: SHELL('ssr-shell'),
      providers: [provideRouter(routes)],
    });
    load(html);
    const app = bootstrapApplication(RoutedApp, {
      target: 'ssr-shell',
      providers: [
        provideClientHydration(),
        provideRouter(routes, { history: new MemoryHistory('/') }),
      ],
    });
    apps.push(app);
    await app.whenStable();
    expect(document.querySelector('ssr-user')).toBeNull();
    expect(document.getElementById('home')?.textContent).toBe('Home');
  });

  it('starts with transferred HTTP data, without a request or a loading state', async () => {
    const serverFetch = () =>
      Promise.resolve(
        new Response('["one","two"]', { headers: { 'Content-Type': 'application/json' } }),
      );
    const { html } = await renderApplication(DataApp, {
      url: '/',
      document: SHELL('ssr-data'),
      providers: [
        provideHttpClient(withHttpTransferCache()),
        { provide: HTTP_FETCH, useValue: serverFetch },
      ],
    });
    load(html);
    const list = document.getElementById('todos');
    const clientFetch = vi.fn(() => Promise.reject(new Error('no request expected')));
    const app = bootstrapApplication(DataApp, {
      target: 'ssr-data',
      providers: [
        provideClientHydration(),
        provideHttpClient(withHttpTransferCache()),
        { provide: HTTP_FETCH, useValue: clientFetch },
      ],
    });
    apps.push(app);
    expect(document.getElementById('loading')).toBeNull();
    await app.whenStable();
    expect(clientFetch).not.toHaveBeenCalled();
    expect(document.getElementById('todos')).toBe(list);
    expect([...document.querySelectorAll('#todos li')].map((li) => li.textContent)).toEqual([
      'one',
      'two',
    ]);
    // Later requests go to the network as usual.
    app.component.instance.todos.reload();
    await vi.waitFor(() => {
      expect(clientFetch).toHaveBeenCalledTimes(1);
    });
    void app.injector.get(PendingTasks);
  });
});

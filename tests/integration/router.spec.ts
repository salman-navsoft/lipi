// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootstrapApplication, type ApplicationRef } from '@lipi-js/platform-browser';
import { MemoryHistory, provideRouter, Router, type RouterEvent } from '@lipi-js/router';
import type { EditPage } from './fixtures/router.js';
import { routes, ShellComponent, UserDetail, UsersApi } from './fixtures/router.js';

let app: ApplicationRef<ShellComponent>;
let router: Router;
let history: MemoryHistory;

function start(url = '/'): void {
  document.body.innerHTML = '<app-shell></app-shell>';
  history = new MemoryHistory(url);
  app = bootstrapApplication(ShellComponent, {
    providers: [provideRouter(routes, { history })],
  });
  router = app.injector.get(Router);
}

const $ = (sel: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(sel);
  if (el === null) throw new Error(`no ${sel}`);
  return el;
};
const main = (): string => $('main').textContent.replace(/\s+/g, ' ').trim();
const settle = () =>
  vi.waitFor(() => {
    expect(router.navigating()).toBe(false);
  });

beforeEach(() => {
  UserDetail.created = UserDetail.destroyed = 0;
  UsersApi.created = UsersApi.destroyed = 0;
});

afterEach(() => {
  app.destroy();
  document.body.innerHTML = '';
});

describe('router-outlet', () => {
  it('runs the initial navigation and renders the routed component after the outlet', async () => {
    start('/');
    await vi.waitFor(() => {
      expect(main()).toBe('Home');
    });
    const outlet = $('router-outlet');
    expect(outlet.nextElementSibling?.tagName).toBe('APP-HOME');
    expect(app.component.instance.activated).toHaveLength(1);
  });

  it('swaps components, renders nested outlets and reuses components when params change', async () => {
    start('/users/1');
    await vi.waitFor(() => {
      expect(main()).toContain('User 1 #1');
    });
    expect(main()).toContain('Users (shell)'); // component-tree provider
    expect(document.querySelectorAll('app-user')).toHaveLength(1);

    await router.navigateByUrl('/users/2');
    expect(main()).toContain('User 2 #1'); // same instance, new params
    expect(UserDetail.created).toBe(1);

    await router.navigateByUrl('/');
    expect(main()).toBe('Home');
    expect(UserDetail.destroyed).toBe(1);
    expect(document.querySelector('app-users')).toBeNull();
    expect(app.component.instance.deactivated).toHaveLength(1);
  });

  it('gives routed components their route providers, once per application', async () => {
    start('/users/1');
    await vi.waitFor(() => {
      expect(main()).toContain('User 1');
    });
    await router.navigateByUrl('/');
    await router.navigateByUrl('/users/2');
    expect(main()).toContain('User 2');
    expect(UsersApi.created).toBe(1);
    app.destroy();
    expect(UsersApi.destroyed).toBe(1);
    start('/'); // afterEach destroys this one
  });

  it('renders children of componentless routes in the same outlet, with inherited params', async () => {
    start('/org/lipi/profile');
    await vi.waitFor(() => {
      expect(main()).toBe('Profile of lipi');
    });
    await router.navigateByUrl('/settings/profile');
    expect(main()).toBe('Profile of -');
  });

  it('shows the ** route for unknown URLs', async () => {
    start('/no/such/page');
    await vi.waitFor(() => {
      expect(main()).toBe('No page at /no/such/page');
    });
  });

  it('loads components lazily', async () => {
    start('/');
    await settle();
    const lazy = await import('./fixtures/router-lazy.js');
    const before = lazy.evaluated.count;
    await router.navigateByUrl('/lazy');
    expect(main()).toBe('Lazy page');
    expect(lazy.evaluated.count).toBe(before);
  });

  it('asks canDeactivate with the live component', async () => {
    start('/edit');
    await vi.waitFor(() => {
      expect(document.querySelector('#field')).not.toBeNull();
    });
    const page = app.component.instance.activated[0] as EditPage;
    page.dirty.set(true);
    expect(await router.navigateByUrl('/')).toBe(false);
    expect(document.querySelector('app-edit')).not.toBeNull();
    page.dirty.set(false);
    expect(await router.navigateByUrl('/')).toBe(true);
    expect(main()).toBe('Home');
  });

  it('reports errors thrown while creating the routed component', async () => {
    start('/');
    await settle();
    const events: RouterEvent[] = [];
    router.events.subscribe((e) => events.push(e));
    await expect(router.navigateByUrl('/broken')).rejects.toThrow('broken page');
    expect(events.at(-1)?.type).toBe('NavigationError');
    expect(router.navigating()).toBe(false);
    expect(await router.navigateByUrl('/users')).toBe(true);
    expect(main()).toContain('Users');
  });

  it('removes the routed component when the app is destroyed', async () => {
    start('/users/1');
    await vi.waitFor(() => {
      expect(main()).toContain('User 1');
    });
    app.destroy();
    expect(UserDetail.destroyed).toBe(1);
    expect(document.querySelector('app-users')).toBeNull();
    start('/');
  });
});

describe('routerLink', () => {
  it('sets href, including query params and fragments, and updates it reactively', async () => {
    start('/');
    await settle();
    expect($('#home').getAttribute('href')).toBe('/');
    expect($('#users').getAttribute('href')).toBe('/users');
    expect($('#query').getAttribute('href')).toBe('/users?sort=name#top');
    app.component.instance.sort.set('age');
    expect($('#query').getAttribute('href')).toBe('/users?sort=age#top');
    expect($('#btn').hasAttribute('href')).toBe(false);
  });

  it('navigates on plain clicks and leaves modified clicks and other targets to the browser', async () => {
    start('/');
    await settle();
    const click = (el: HTMLElement, init: MouseEventInit = {}) => {
      const event = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        button: 0,
        ...init,
      });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(click($('#users'), { ctrlKey: true })).toBe(false);
    expect(click($('#users'), { button: 1 })).toBe(false);
    expect(click($('#blank'))).toBe(false);
    expect(router.url()).toBe('/');

    expect(click($('#users'))).toBe(true);
    await vi.waitFor(() => {
      expect(router.url()).toBe('/users');
    });
    expect(history.path()).toBe('/users');
    expect(click($('#btn'))).toBe(true); // non-anchor elements navigate too
    await vi.waitFor(() => {
      expect(main()).toBe('Profile of -');
    });
  });

  it('resolves relative links against the enclosing route', async () => {
    start('/users');
    await vi.waitFor(() => {
      expect(document.querySelectorAll('a.user')).toHaveLength(2);
    });
    const links = [...document.querySelectorAll('a.user')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/users/1', '/users/2']);
    ($('a.user') as HTMLAnchorElement).click();
    await vi.waitFor(() => {
      expect(main()).toContain('User 1');
    });
    expect($('#up').getAttribute('href')).toBe('/users');
    expect($('#next').getAttribute('href')).toBe('/users/2');
    $('#next').click();
    await vi.waitFor(() => {
      expect(main()).toContain('User 2');
    });
    expect($('#next').getAttribute('href')).toBe('/users/3');
    $('#up').click();
    await vi.waitFor(() => {
      expect(document.querySelector('app-user')).toBeNull();
    });
    expect(router.url()).toBe('/users');
  });
});

describe('routerLinkActive', () => {
  it('toggles classes and aria-current for links on the element or inside it', async () => {
    start('/');
    await settle();
    expect($('#home').className).toBe('active');
    expect($('#users').className).toBe('');
    expect($('#group').className).toBe('');
    expect($('#rla').textContent).toBe('false');

    await router.navigateByUrl('/users/2');
    expect($('#home').className).toBe(''); // exact
    expect($('#users').className).toBe('active on'); // subset
    expect($('#users').getAttribute('aria-current')).toBe('page');

    await router.navigateByUrl('/settings/profile');
    expect($('#users').className).toBe('');
    expect($('#users').hasAttribute('aria-current')).toBe(false);
    expect($('#group').className).toBe('open');
    expect($('#rla').textContent).toBe('true');

    // routerLinkActive written before routerLink on the same element.
    expect($('#reversed').className).toBe('');
    await router.navigateByUrl('/edit');
    expect($('#reversed').className).toBe('active');
  });
});

describe('history', () => {
  it('re-renders on back and forward', async () => {
    start('/');
    await settle();
    await router.navigateByUrl('/users/1');
    await router.navigateByUrl('/edit');
    history.back();
    await vi.waitFor(() => {
      expect(main()).toContain('User 1');
    });
    history.back();
    await vi.waitFor(() => {
      expect(main()).toBe('Home');
    });
    history.forward();
    await vi.waitFor(() => {
      expect(main()).toContain('User 1');
    });
  });

  it('emits a complete event sequence per navigation', async () => {
    start('/');
    await settle();
    const events: RouterEvent[] = [];
    router.events.subscribe((e) => events.push(e));
    await router.navigateByUrl('/users');
    expect(events.map((e) => e.type)).toEqual([
      'NavigationStart',
      'RoutesRecognized',
      'GuardsCheckStart',
      'GuardsCheckEnd',
      'ResolveStart',
      'ResolveEnd',
      'NavigationEnd',
    ]);
  });
});

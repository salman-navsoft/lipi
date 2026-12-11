// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserHistory, HashHistory, MemoryHistory } from './history.js';

beforeEach(() => {
  history.replaceState(null, '', '/');
});
afterEach(() => {
  document.head.innerHTML = '';
  history.replaceState(null, '', '/');
});

describe('BrowserHistory', () => {
  it('reads and writes real paths with state', () => {
    const h = new BrowserHistory();
    h.push('/users/1?x=1#f', { s: 1 });
    expect(location.pathname).toBe('/users/1');
    expect(h.path()).toBe('/users/1?x=1#f');
    expect(h.state()).toEqual({ s: 1 });
    h.replace('/b', undefined);
    expect(h.path()).toBe('/b');
    expect(h.state()).toBeNull();
    expect(h.href('/x')).toBe('/x');
  });

  it('honors <base href>', () => {
    document.head.innerHTML = '<base href="/app/">';
    history.replaceState(null, '', '/app/users');
    const h = new BrowserHistory();
    expect(h.path()).toBe('/users');
    expect(h.href('/users/2')).toBe('/app/users/2');
    h.push('/x', null);
    expect(location.pathname).toBe('/app/x');
    history.replaceState(null, '', '/app');
    expect(h.path()).toBe('/');
    history.replaceState(null, '', '/application'); // not under the base
    expect(h.path()).toBe('/application');
  });

  it('reports back/forward and stops when unsubscribed', async () => {
    const h = new BrowserHistory();
    const listener = vi.fn();
    const stop = h.listen(listener);
    h.push('/a', { n: 1 });
    h.push('/b', { n: 2 });
    history.back();
    await vi.waitFor(() => {
      expect(listener).toHaveBeenCalledWith('/a', { n: 1 });
    });
    stop();
    history.back();
    await new Promise((r) => setTimeout(r, 20));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('HashHistory', () => {
  it('keeps the app URL in the hash', async () => {
    history.replaceState(null, '', '/index.html');
    const h = new HashHistory();
    expect(h.path()).toBe('/');
    h.push('/users/1?x=1', null);
    expect(location.pathname).toBe('/index.html');
    expect(location.hash).toBe('#/users/1?x=1');
    expect(h.path()).toBe('/users/1?x=1');
    expect(h.href('/a')).toBe('/index.html#/a');
    const listener = vi.fn();
    const stop = h.listen(listener);
    h.push('/two', null);
    history.back();
    await vi.waitFor(() => {
      expect(listener).toHaveBeenCalledWith('/users/1?x=1', null);
    });
    stop();
  });
});

describe('MemoryHistory', () => {
  it('keeps a stack and notifies listeners on back/forward/go', () => {
    const h = new MemoryHistory('/start');
    const seen: string[] = [];
    const stop = h.listen((url) => seen.push(url));
    h.push('/a', null);
    h.push('/b', { x: 1 });
    h.back();
    h.back();
    h.back(); // nothing before the first entry
    h.forward();
    h.go(1);
    h.go(5); // out of range
    expect(seen).toEqual(['/a', '/start', '/a', '/b']);
    expect(h.state()).toEqual({ x: 1 });
    h.back();
    h.push('/c', null); // drops the forward entries
    expect(h.length).toBe(3);
    h.replace('/d', null);
    expect(h.path()).toBe('/d');
    stop();
    h.back();
    expect(seen).toHaveLength(5);
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { bootstrapApplication, type ApplicationRef } from '@lipi-js/platform-browser';
import { Counter, DiRootComponent, GREETING, Panel } from './fixtures/di.js';

let app: ApplicationRef<DiRootComponent> | null = null;
afterEach(() => {
  app?.destroy();
  app = null;
  document.body.innerHTML = '';
});

const leaves = (): string[] => [...document.querySelectorAll('.leaf')].map((e) => e.textContent);

describe('dependency injection through the component tree', () => {
  it('resolves component, ancestor and root providers', () => {
    Panel.created = 0;
    document.body.innerHTML = '<x-di-root></x-di-root>';
    app = bootstrapApplication(DiRootComponent);
    // Each <x-section> provides its own Panel, shared by its two leaves;
    // GREETING comes from the root component; Counter from the root injector.
    expect(leaves()).toEqual(['1|hello|0', '1|hello|0', '2|hello|0', '2|hello|0']);
    app.component.instance.counter.count.set(3);
    expect(leaves()).toEqual(['1|hello|3', '1|hello|3', '2|hello|3', '2|hello|3']);
    expect(app.injector.get(Counter)).toBe(app.component.instance.counter);
  });

  it('creates and destroys component-provided services with their component', () => {
    Panel.created = 0;
    Panel.destroyed = 0;
    document.body.innerHTML = '<x-di-root></x-di-root>';
    app = bootstrapApplication(DiRootComponent);
    app.component.instance.showExtra.set(true);
    expect(Panel.created).toBe(3);
    expect(document.querySelector('.extra .leaf')?.textContent).toBe('3|hello|0');
    app.component.instance.showExtra.set(false);
    expect(Panel.destroyed).toBe(1);
    const root = app.component.instance;
    app.destroy();
    app = null;
    expect(Panel.destroyed).toBe(3);
    expect(root.log).toEqual(['destroyed']);
  });

  it('accepts application providers that override root services', () => {
    class FakeCounter extends Counter {}
    document.body.innerHTML = '<x-di-root></x-di-root>';
    app = bootstrapApplication(DiRootComponent, {
      providers: [{ provide: Counter, useClass: FakeCounter }],
    });
    expect(app.component.instance.counter).toBeInstanceOf(FakeCounter);
    expect(app.injector.get(GREETING, { optional: true })).toBeNull(); // provided by a component, not the app
  });
});

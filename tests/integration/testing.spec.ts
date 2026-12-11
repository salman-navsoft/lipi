// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { provideHttpClient } from '@lipi-js/http';
import { HttpTestingController, provideHttpClientTesting } from '@lipi-js/http/testing';
import { cleanup, navigate, provideRouterTesting, render, TestBed } from '@lipi-js/testing';
import {
  CounterComponent,
  Greeter,
  Local,
  ShellComponent,
  testRoutes,
  UsersComponent,
} from './fixtures/testing.js';

afterEach(cleanup);

describe('render', () => {
  it('renders with inputs, updates with setInput and DOM events, and attaches to the page', () => {
    const fixture = render(CounterComponent, { inputs: { name: 'LIPI', start: 2 } });
    expect(fixture.element.isConnected).toBe(true);
    expect(fixture.text('.greeting')).toBe('Hello, LIPI');
    expect(fixture.text('.count')).toBe('2');
    fixture.query<HTMLButtonElement>('button')?.click();
    expect(fixture.instance.count()).toBe(3);
    expect(fixture.text('.count')).toBe('3');
    fixture.setInput('name', 'tests');
    expect(fixture.text('.greeting')).toBe('Hello, tests');
    expect(fixture.queryAll('p, span')).toHaveLength(2);
    expect(fixture.text()).toBe('Hello, tests+3'); // whitespace between tags is removed by the compiler
  });

  it('injects from the component injector and from TestBed', () => {
    const fixture = render(CounterComponent);
    expect(fixture.inject(Local).id).toBe('local');
    expect(TestBed.inject(Greeter)).toBe(fixture.inject(Greeter));
    expect(() => TestBed.inject(Local)).toThrow(/LIPI-DI001/);
  });

  it('overrides providers before the first render', () => {
    class MockGreeter extends Greeter {
      override greet(name: string): string {
        return `Mock ${name}`;
      }
    }
    TestBed.overrideProvider(Greeter, { useClass: MockGreeter });
    expect(render(CounterComponent).text('.greeting')).toBe('Mock world');
    expect(() => {
      TestBed.configure({ providers: [] });
    }).toThrow(/LIPI-T001/);
  });

  it('cleans up: destroys fixtures and resets TestBed between tests', () => {
    const before = CounterComponent.destroyed;
    const fixture = render(CounterComponent);
    const greeter = TestBed.inject(Greeter);
    cleanup();
    expect(CounterComponent.destroyed).toBe(before + 1);
    expect(fixture.element.isConnected).toBe(false);
    expect(TestBed.inject(Greeter)).not.toBe(greeter);
    render(CounterComponent, { attach: false }).destroy();
    expect(CounterComponent.destroyed).toBe(before + 2);
  });
});

describe('routing and HTTP', () => {
  it('navigates with the testing router', async () => {
    TestBed.configure({ providers: [provideRouterTesting(testRoutes, '/pages/1')] });
    const fixture = render(ShellComponent);
    await fixture.whenStable();
    expect(fixture.text('h1')).toBe('Page 1');
    expect(await navigate('/pages/2')).toBe(true);
    expect(fixture.text('h1')).toBe('Page 2');
  });

  it('works with the HTTP testing backend', async () => {
    const fixture = render(UsersComponent, {
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    TestBed.inject(HttpTestingController).expectOne('/api/users').flush(['Ada', 'Grace']);
    await fixture.whenStable();
    expect(fixture.queryAll('li').map((li) => li.textContent)).toEqual(['Ada', 'Grace']);
    TestBed.inject(HttpTestingController).verify();
  });
});

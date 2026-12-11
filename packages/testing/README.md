# @lipi-js/testing

Test utilities for LIPI components and services. They work with any test
runner, in jsdom or in a real browser.

Dependencies: `@lipi-js/core`, `@lipi-js/reactivity`, `@lipi-js/router`,
`@lipi-js/runtime`.

```ts
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, TestBed } from '@lipi-js/testing';

afterEach(cleanup); // automatic when the runner exposes a global afterEach

it('greets', () => {
  TestBed.overrideProvider(Greeter, { useClass: FakeGreeter }); // or useValue / useFactory
  const fixture = render(GreetingComponent, { inputs: { name: 'Ada' } });
  expect(fixture.text('p')).toBe('Hi Ada');
  fixture.setInput('name', 'Grace');
  expect(fixture.text('p')).toBe('Hi Grace');
});
```

Component specs must be compiled by the `lipi()` plugin: add it to the
Vitest config (projects created by `lipi new` already have it).

## API

| API                                                                       | Does                                                                                                                      |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `render(Component, { inputs, providers, attach })`                        | Creates the component with TestBed's injector and adds it to `document.body` (unless `attach: false`). Returns a fixture. |
| `fixture.instance`, `.element`                                            | The component instance and its host element.                                                                              |
| `fixture.setInput(name, value)`                                           | Updates an input. Bindings update immediately: there is no `detectChanges()`.                                             |
| `fixture.query(sel)`, `.queryAll(sel)`, `.text(sel?)`                     | Queries inside the host; `text` collapses whitespace.                                                                     |
| `fixture.inject(token)`                                                   | Resolves from the component's own injector (its `providers` first).                                                       |
| `await fixture.whenStable()`                                              | Waits for navigation and HTTP requests (`PendingTasks`).                                                                  |
| `fixture.destroy()`                                                       | Destroys the component early.                                                                                             |
| `TestBed.configure({ providers })`                                        | Root providers for this test.                                                                                             |
| `TestBed.overrideProvider(token, { useValue \| useFactory \| useClass })` | Replaces a service for this test.                                                                                         |
| `TestBed.inject(token)`, `TestBed.injector`                               | The test's root injector, shared by all renders in the test.                                                              |
| `cleanup()`                                                               | Destroys fixtures and the injector, and resets TestBed.                                                                   |
| `provideRouterTesting(routes, url)`, `await navigate(url)`                | The router with in-memory history; navigate and wait.                                                                     |

`configure`, `overrideProvider` and `render` with `providers` must come
before the first `render()` or `inject()` in a test (`LIPI-T001`). For HTTP,
add `provideHttpClient(), provideHttpClientTesting()` (from
`@lipi-js/http/testing`) and answer requests through `HttpTestingController`.

## Error codes

| Code        | Meaning                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------- |
| `LIPI-T001` | `TestBed.configure()`/`overrideProvider()` called after the first `render()` or `inject()`. |

## Not included

Component harnesses, DOM event helpers (use your runner's: `userEvent` in
Vitest's browser mode, or `dispatchEvent`), and fake timers (use the
runner's).

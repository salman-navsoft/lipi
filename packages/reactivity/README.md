# @lipi-js/reactivity

LIPI's fine-grained reactive engine: signals, computed values, effects,
batching and async resources. It has no dependencies and is platform-neutral.
The only platform API it uses is `AbortController`, in `resource()`.

```ts
import { signal, computed, effect, batch } from '@lipi-js/reactivity';

const count = signal(0);
const doubled = computed(() => count() * 2);

const ref = effect((onCleanup) => {
  console.log(count(), doubled());
  onCleanup(() => console.log('before next run / on destroy'));
});

count.set(5);
count.update((v) => v + 1);
batch(() => {
  count.set(10);
  count.set(11);
}); // effect runs once
ref.destroy();
```

App code normally imports these from `@lipi-js/core`, which re-exports them.

## API

| API                                                      | Summary                                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `signal(value, { equal?, debugName? })`                  | Writable signal: call it to read; `.set(v)`, `.update(fn)`, `.asReadonly()`.                                        |
| `computed(fn, { equal?, debugName? })`                   | Lazy, memoized derived signal. Errors are cached and rethrown on read.                                              |
| `effect(fn, { debugName? })`                             | Runs `fn(onCleanup)` now and whenever its dependencies change. Returns `{ destroy() }`.                             |
| `batch(fn)`                                              | Defers effects until `fn` returns (nestable). Returns `fn`'s result.                                                |
| `untracked(fn)`                                          | Reads inside `fn` don't become dependencies.                                                                        |
| `resource({ params?, loader, defaultValue?, initial? })` | Async value as signals: `value`, `status`, `error`, `isLoading`, plus `reload()`, `set()`, `update()`, `destroy()`. |
| `isSignal(x)`                                            | Type guard for signals and computeds.                                                                               |

## Semantics

- **Equality:** writes and recomputations that are `equal` (default
  `Object.is`) to the previous value don't notify anyone. Mutating an object
  in place is invisible; set a new reference instead.
- **Only what depends on a change runs.** Dependencies are re-collected on
  every run, so conditional reads are handled.
- **Glitch-free:** a computed never observes a mix of old and new values,
  and in a diamond the join recomputes once per change.
- **Synchronous scheduling:** effects re-run right after a write, or when the
  outermost `batch()` ends. A new effect runs immediately when created. Within
  one flush, effects run in creation order. An effect disposed earlier in the
  flush doesn't run.
- **Ownership:** effects created inside another effect are destroyed when that
  effect re-runs or is destroyed. Cleanups run newest-first.
- **Errors:** an error from an effect is rethrown from the write (or `batch`)
  that triggered the flush, after the other effects have run. Several errors
  are rethrown as an `AggregateError`. A failed effect stays subscribed and
  can recover. If an effect's _first_ run throws, the effect is destroyed and
  the error propagates from `effect()`.
- **Memory:** a computed only subscribes to its sources while something
  observes it. Unobserved computeds are re-validated by version checks and
  can be garbage-collected.

### `resource()` initial value

`initial(params)` is called once, for the first params. When it returns
`{ value }`, the resource starts `resolved` with that value and the loader
doesn't run (for example, with data the server rendered with). Later
changes load normally.

### `resource()` status transitions

| From                         | Trigger                                 | To                                        |
| ---------------------------- | --------------------------------------- | ----------------------------------------- |
| any                          | `params` returns `undefined`            | `idle` (value reset to `defaultValue`)    |
| any                          | `params` changes / first load           | `loading` (value reset to `defaultValue`) |
| `resolved`, `error`, `local` | `reload()`                              | `reloading` (value kept)                  |
| `loading`/`reloading`        | loader resolves / rejects               | `resolved` / `error`                      |
| any                          | `set()` / `update()`                    | `local` (any load in progress is aborted) |
| any                          | `params` or loader throws synchronously | `error`                                   |

Only the newest load can write: earlier loads are aborted through their
`abortSignal`, and their late results are ignored. Destroying the resource,
or the owner scope it was created in, aborts the current load.

## Error codes

| Code        | Meaning                                                                     |
| ----------- | --------------------------------------------------------------------------- |
| `LIPI-R001` | Possible infinite loop: effects still re-triggering after 100 flush passes. |
| `LIPI-R002` | Signal written inside a `computed` (also inside `untracked` within one).    |
| `LIPI-R003` | Effect created inside a `computed`.                                         |
| `LIPI-R004` | A `computed` depends on itself (cycle).                                     |
| `LIPI-R005` | Several effects threw during one flush (`AggregateError`).                  |
| `LIPI-R006` | Cleanup registered on an owner that was already disposed.                   |
| `LIPI-R007` | Effect or scope created inside a disposed owner.                            |
| `LIPI-R008` | A `resource` loader didn't return a Promise/thenable.                       |

## Internal entry point

`@lipi-js/reactivity/internal` exposes owner scopes (`createOwner`,
`runWithOwner`, `disposeOwner`, `addCleanup`, `getActiveOwner`) for
`@lipi-js/runtime`. It isn't part of the public API and may change in any
release.

## Known limitations

- Computeds re-validate recursively, so extremely deep chains of computeds
  (tens of thousands) can exhaust the call stack. 1,000-deep chains are
  tested. Change propagation (the push phase) is iterative.
- There is no development mode with extra warnings (for example, for
  signals written during rendering); errors that LIPI detects are thrown in
  every build.

## Benchmarks

`pnpm bench` builds the package and runs
[`src/reactivity.bench.ts`](src/reactivity.bench.ts) against the built
output. The results describe LIPI alone and are not comparisons with other
libraries.

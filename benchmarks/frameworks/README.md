# benchmarks/frameworks

A reproducible cross-framework benchmark (STEP 15). The same table app is
implemented in every framework, built for production, and measured in Chrome
with Playwright. The results are written to
[results/results.json](results/) and [PERFORMANCE.md](../../PERFORMANCE.md) is
generated from them.

```sh
pnpm bench:frameworks                    # build everything, 15 runs, write the report
pnpm bench:frameworks --runs 5 --frameworks lipi,vanilla --operations swap,select
pnpm bench:frameworks --check            # verify every app renders correct results, no timing
```

| Option         | Default | Meaning                                                            |
| -------------- | ------- | ------------------------------------------------------------------ |
| `--runs`       | 15      | Measured samples per operation and framework                       |
| `--warmups`    | 5       | Warm-up iterations in the page before each measured click          |
| `--throttle`   | 4       | Chrome CPU throttling rate during the measured click and startup   |
| `--seed`       | random  | Seed for the run order (recorded, so an order can be reproduced)   |
| `--frameworks` | all     | Comma-separated app ids from `apps/`                               |
| `--operations` | all     | Comma-separated operation ids (see below)                          |
| `--check`      | off     | One run per operation, no throttling or tracing; writes no results |

## Layout

| Path                                         | Contents                                                    |
| -------------------------------------------- | ----------------------------------------------------------- |
| [apps/](apps/)                               | One private Vite package per framework (`@lipi-bench/<id>`) |
| [shared/data.ts](shared/data.ts)             | Seeded row data used by every app (identical labels)        |
| [shared/bench.css](shared/bench.css)         | The one stylesheet every app uses                           |
| [runner/run.ts](runner/run.ts)               | The runner (Playwright, Chrome DevTools Protocol)           |
| [runner/operations.ts](runner/operations.ts) | The operations and the exact DOM each must produce          |
| [runner/report.ts](runner/report.ts)         | Generates PERFORMANCE.md from results.json                  |

The benchmark apps are workspace packages only so that pnpm installs their
dependencies. They are private, never published, and no LIPI package depends
on them; each framework is a dependency of its own app package only.

## The apps

| App       | Source                                                            | Build                                         |
| --------- | ----------------------------------------------------------------- | --------------------------------------------- |
| `vanilla` | Written for this suite (template cloning, one delegated listener) | Vite                                          |
| `lipi`    | Written for this suite (a signal per row label)                   | Vite + `@lipi-js/compiler`, packages' `dist/` |
| `angular` | js-framework-benchmark `keyed/angular-cf-signals-nozone`          | Angular CLI (`@angular/build:application`)    |
| `react`   | js-framework-benchmark `keyed/react-hooks`                        | Vite (JSX by Oxc, automatic runtime)          |
| `vue`     | js-framework-benchmark `keyed/vue`                                | Vite + `@vitejs/plugin-vue`                   |
| `svelte`  | js-framework-benchmark `keyed/svelte` (runes)                     | Vite + `@sveltejs/vite-plugin-svelte`         |
| `solid`   | js-framework-benchmark `keyed/solid-next` (Solid 2)               | Vite + `@solidjs/vite-plugin`                 |

The five adapted apps come from
[js-framework-benchmark](https://github.com/krausest/js-framework-benchmark)
(Apache-2.0, copy of the license in
[apps/LICENSE-js-framework-benchmark.txt](apps/LICENSE-js-framework-benchmark.txt)),
whose implementations are maintained with input from each framework's
community. Each adapted file says where it comes from. The changes, the same
for all of them:

- the markup follows the contract below (a flat button bar; `class="remove"`
  instead of Bootstrap's glyphicon classes; no `href="#"` on links, so the
  Angular app no longer needs `preventDefault()`);
- rows come from the shared `buildData()` (apps that wrap rows in signals or
  classes, as the originals do, wrap the shared rows);
- the build uses Vite where the original used webpack or Rollup, and the
  Angular app uses the Angular CLI as the original does.

The state and update logic (and framework-specific hints such as Vue's
`v-memo` and React's `memo`) are unchanged. These apps are outside the LIPI
type-check and lint, because their frameworks' own compilers build them.
The contract markup (`<a>` without `href`) is not accessible; the Svelte
compiler warns about it. It is kept because every framework must render the
same DOM.

## The app contract

Every app renders buttons with the ids `run` (create 1,000 rows), `runlots`
(10,000), `add` (append 1,000), `update` (every 10th label + `" !!!"`),
`clear` and `swaprows` (rows at index 1 and 998), and a
`<tbody>` with one `<tr>` per row:

```html
<!-- class "danger" only on the selected row -->
<tr class="danger">
  <td class="col-md-1">{id}</td>
  <!-- clicking the link selects the row -->
  <td class="col-md-4"><a>{label}</a></td>
  <!-- clicking the link removes the row -->
  <td class="col-md-1">
    <a><span class="remove"></span></a>
  </td>
  <td class="col-md-6"></td>
</tr>
```

Rows come from `buildData()` in shared/data.ts, so ids and labels are the same
in every framework. Each app must be written the way its framework's own
documentation recommends; no app may skip work the others do.

## Operations

| Id           | Measures                                    |
| ------------ | ------------------------------------------- |
| `create1k`   | Create 1,000 rows on an empty table         |
| `replace1k`  | Replace 1,000 rows with 1,000 new ones      |
| `update10th` | Update the label of every 10th row of 1,000 |
| `select`     | Highlight one row of 1,000                  |
| `swap`       | Swap rows 2 and 999 of 1,000                |
| `remove`     | Remove one row of 1,000                     |
| `create10k`  | Create 10,000 rows on an empty table        |
| `append1k`   | Append 1,000 rows to a table of 1,000       |
| `clear1k`    | Remove all 1,000 rows                       |

## Method

- **One sample** = a fresh browser context: load the app, run the warm-up
  iterations, force a garbage collection, switch on CPU throttling, start a
  Chrome trace, click, wait until the table has exactly the expected content,
  wait two frames, stop the trace.
- **Duration** is taken from the trace: from the start of the click's
  `EventDispatch` to the end of the last `Paint` on the renderer main thread
  after it. **Script time** is the duration of that `EventDispatch`.
- **Correctness**: after every click the runner checks the exact row count and
  the affected cells (ids, labels, the selected row). A sample whose DOM never
  matches fails, is listed under "Failures" in the report, and is not timed.
- **Order**: for every operation and run, the frameworks run in a seeded random
  order, so slow drift of the machine does not favour one framework.
- **Memory**: JS heap (`Runtime.getHeapUsage`) after a forced GC, after load,
  after creating 1,000 rows, and after five more create/clear cycles.
- **Startup**: first contentful paint of a cold load with the same CPU
  throttling. Every app renders its whole UI from JavaScript.
- **Bundle size**: the JavaScript files of the production build, uncompressed,
  gzip (level 9) and brotli (quality 11).
- **Statistics**: median, mean, and the 95% confidence interval of the mean
  (Student's t). All numbers in PERFORMANCE.md are computed from the raw
  samples in results.json.

This follows the operations and the click-to-paint measurement of
[js-framework-benchmark](https://github.com/krausest/js-framework-benchmark),
but it is a separate, smaller suite; its numbers are not comparable with
js-framework-benchmark results.

## Adding a framework

1. Create `apps/<id>/` with a `package.json` named `@lipi-bench/<id>` (private,
   a `build` script producing `dist/` with `base: './'`), using
   `shared/data.ts` and `shared/bench.css`.
2. Add it to `FRAMEWORKS` in [runner/frameworks.ts](runner/frameworks.ts) with
   the package whose version should be reported.
3. Run `pnpm bench:frameworks --check --frameworks <id>`.

The runner serves the apps from a local static server bound to 127.0.0.1,
which only serves files inside each app's `dist/` folder.

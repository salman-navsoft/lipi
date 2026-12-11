# benchmarks

| Benchmark                                      | What it measures                                                                                     | Command                 |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------- |
| [frameworks/](frameworks/README.md)            | LIPI against vanilla JS and other frameworks in Chrome: DOM operations, startup, memory, bundle size | `pnpm bench:frameworks` |
| `packages/reactivity/src/reactivity.bench.ts`  | signal, computed and effect micro-benchmarks                                                         | `pnpm bench`            |
| `packages/compiler-parser/src/parser.bench.ts` | template parse time                                                                                  | `pnpm bench`            |

Micro-benchmarks are files named `*.bench.ts` (in `packages/*/src` or here),
run against the built packages. Results of the framework comparison are in
[PERFORMANCE.md](../PERFORMANCE.md); no other results are published.

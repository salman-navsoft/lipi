# tools

Repository tooling. It is not published.

- [scripts/](scripts/): maintenance scripts, run with Node's built-in TypeScript type stripping. `check-layers.ts` enforces the package layering rules, and `check-exports.ts` verifies that built package entries load.
- [build/](build/): release build helpers. Bundling the `compiler-*` packages into `@lipi-js/compiler` (ADR-012) lands here in STEP 16.
- [benchmarks/](benchmarks/): the shared benchmark harness used by the suites in [/benchmarks](../benchmarks). It arrives with the first macro-benchmarks in STEP 15.

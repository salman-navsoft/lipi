# LIPI Framework

An Angular-like frontend framework with its own template compiler and a
fine-grained, signal-based runtime. The goal is the complete developer
experience Angular offers (components, DI, templates, router, forms, HTTP),
with templates compiled to direct DOM instructions instead of a Virtual DOM or
zone.js.

> **Status: pre-release (0.0.0).** Everything in the feature list below is
> implemented and tested, but no version has been published to npm and the
> public API may still change before 1.0. The open items for 1.0 are in
> [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md). Not ready for production use.

Features: components with signals and compiled templates (`@if`, `@for`,
`@switch`, `@let`, bindings, events, scoped styles), the Vite plugin,
dependency injection, directives, pipes, content projection, the router,
forms, the HTTP client, the `lipi` CLI, server rendering and hydration, the
HTML sanitizer with Trusted Types, testing utilities, animations, i18n and
devtools. Templates are type-checked (`lipi check`), and a language server
(`@lipi-js/language-service`) brings template errors, hover, go-to-definition
and completion to editors with LSP support. Not available yet: a VS Code
extension (see [ROADMAP.md](ROADMAP.md)).

A cross-framework benchmark against Angular, React, Vue, Svelte, Solid and
vanilla JS is in [benchmarks/frameworks](benchmarks/frameworks/README.md),
with measured results for one machine in [PERFORMANCE.md](PERFORMANCE.md).

## Example

```ts
import { Component, signal } from '@lipi-js/core';

@Component({
  selector: 'app-home',
  templateUrl: './home.component.html',
})
export class HomeComponent {
  title = 'Welcome to LIPI';
  count = signal(0);
  increment() {
    this.count.update((v) => v + 1);
  }
}
```

<!-- prettier-ignore -->
```html
<h1>{{ title }}</h1>
<h2>Count: {{ count() }}</h2>
<button (click)="increment()">Increase</button>
@if (count() > 10) {
  <p>Maximum reached!</p>
}
```

To build an app of your own, follow [GETTING_STARTED.md](GETTING_STARTED.md).
The [examples](examples/README.md) (counter, todo, router, forms, HTTP, SSR)
run from this repository: `pnpm build`, then for example
`pnpm --filter @lipi-js/example-todo dev`.

## Repository layout

| Path          | Contents                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `packages/`   | The `@lipi-js/*` packages (see the table in [ARCHITECTURE.md §8](ARCHITECTURE.md#8-package-responsibilities-and-communication)) |
| `tools/`      | Repository scripts and build helpers                                                                                            |
| `examples/`   | Example applications                                                                                                            |
| `tests/`      | Cross-package unit, integration and e2e tests                                                                                   |
| `benchmarks/` | Benchmark suites                                                                                                                |
| `docs/`       | Documentation                                                                                                                   |

## Development

Requires Node.js ≥ 22.18 and pnpm (enable it with `corepack enable pnpm`).

```bash
pnpm install
pnpm verify      # build, typecheck, lint, format check, test, export check
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for every command and the contribution
rules.

## Documentation

- [INSTALLATION.md](INSTALLATION.md): requirements and setup
- [GETTING_STARTED.md](GETTING_STARTED.md): a first app, step by step
- [docs/template-grammar.md](docs/template-grammar.md): template syntax
- [API_REFERENCE.md](API_REFERENCE.md): every public export
- [docs/errors.md](docs/errors.md): every error code
- [SECURITY.md](SECURITY.md): the security model
- [PERFORMANCE.md](PERFORMANCE.md): benchmark results
- [ARCHITECTURE.md](ARCHITECTURE.md): how the framework is built
- [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md): why it is built that way
- [CHANGELOG.md](CHANGELOG.md), [ROADMAP.md](ROADMAP.md): changes and milestones
- [CONTRIBUTING.md](CONTRIBUTING.md): working on LIPI

Each package also has a README in `packages/<name>/`.

## License

[MIT](LICENSE)

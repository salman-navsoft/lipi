/**
 * Package layering rules from ARCHITECTURE.md §1, as data plus a pure checker.
 * `check-layers.ts` feeds it the real workspace; `layers.spec.ts` feeds it fixtures.
 */

/** Runtime-side packages and their layer. A package may depend only on lower layers. */
export const RUNTIME_LAYERS: Readonly<Record<string, number>> = {
  reactivity: 0,
  di: 0,
  core: 1,
  runtime: 2,
  'platform-browser': 3,
  'platform-server': 3,
  hydration: 3,
  common: 4,
  router: 4,
  forms: 4,
  http: 4,
  animations: 4,
  i18n: 4,
  ssr: 5,
  testing: 5,
  devtools: 5,
};

/** Same-layer dependencies that the architecture explicitly allows: [from, to]. */
export const SAME_LAYER_EXCEPTIONS: readonly (readonly [string, string])[] = [
  ['router', 'common'],
  ['hydration', 'platform-browser'],
];

/** Build-side packages, in order. A package may depend only on packages to its left. */
export const BUILD_ORDER: readonly string[] = [
  'compiler-ast',
  'compiler-parser',
  'compiler-analysis',
  'compiler-optimizer',
  'compiler-codegen',
  'compiler',
  'language-service',
  'cli',
];

/** Third-party runtime dependencies allowed per package (ADR-015). Others must have none. */
export const ALLOWED_EXTERNAL_DEPS: Readonly<Record<string, readonly string[]>> = {
  compiler: ['typescript', 'vite'],
  cli: ['vite'],
  'language-service': ['typescript'],
};

/** What the checker needs to know about one workspace package. */
export interface PackageInfo {
  /** Directory name, e.g. `router` for `@lipi-js/router`. */
  name: string;
  /** Names of `@lipi-js/*` dependencies (without scope) from package.json. */
  lipiDeps: string[];
  /** Non-`@lipi-js` entries of `dependencies` and `peerDependencies`. */
  externalDeps: string[];
  /** Directory names referenced from tsconfig.json `references`. */
  tsReferences: string[];
  /** `@lipi-js/*` packages (without scope) imported from production source files. */
  importedLipi: string[];
  /** `@lipi-js/*` packages imported from tests/benchmarks (may also use devDependencies). */
  testImportedLipi?: string[];
  /** `@lipi-js/*` devDependencies (without scope). */
  lipiDevDeps?: string[];
}

function isAllowedEdge(from: string, to: string): string | null {
  const fromRt = RUNTIME_LAYERS[from];
  const toRt = RUNTIME_LAYERS[to];
  const fromBuild = BUILD_ORDER.indexOf(from);
  const toBuild = BUILD_ORDER.indexOf(to);

  if (fromRt !== undefined && toRt !== undefined) {
    if (toRt < fromRt) return null;
    if (SAME_LAYER_EXCEPTIONS.some(([a, b]) => a === from && b === to)) return null;
    return `@lipi-js/${from} (layer ${fromRt}) must not depend on @lipi-js/${to} (layer ${toRt})`;
  }
  if (fromBuild !== -1 && toBuild !== -1) {
    if (toBuild < fromBuild) return null;
    return `@lipi-js/${from} must not depend on @lipi-js/${to} (build packages may only depend on earlier stages)`;
  }
  return `@lipi-js/${from} must not depend on @lipi-js/${to} (compiler and runtime packages are independent, ADR-003)`;
}

/** Returns human-readable violations; an empty array means the workspace is valid. */
export function findLayerViolations(packages: readonly PackageInfo[]): string[] {
  const errors: string[] = [];
  const known = new Set(packages.map((p) => p.name));

  for (const pkg of packages) {
    if (RUNTIME_LAYERS[pkg.name] === undefined && !BUILD_ORDER.includes(pkg.name)) {
      errors.push(`@lipi-js/${pkg.name} is not assigned to a layer in tools/scripts/layers.ts`);
      continue;
    }

    for (const dep of pkg.lipiDeps) {
      if (!known.has(dep)) {
        errors.push(`@lipi-js/${pkg.name} depends on unknown package @lipi-js/${dep}`);
        continue;
      }
      const problem = isAllowedEdge(pkg.name, dep);
      if (problem) errors.push(problem);
    }

    const allowedExternal = ALLOWED_EXTERNAL_DEPS[pkg.name] ?? [];
    for (const ext of pkg.externalDeps) {
      if (!allowedExternal.includes(ext)) {
        errors.push(
          `@lipi-js/${pkg.name} has disallowed third-party dependency '${ext}' (ADR-015)`,
        );
      }
    }

    for (const imported of pkg.importedLipi) {
      if (imported !== pkg.name && !pkg.lipiDeps.includes(imported)) {
        errors.push(
          `@lipi-js/${pkg.name} imports @lipi-js/${imported} without declaring it in package.json`,
        );
      }
    }

    for (const imported of pkg.testImportedLipi ?? []) {
      if (
        imported !== pkg.name &&
        !pkg.lipiDeps.includes(imported) &&
        !(pkg.lipiDevDeps ?? []).includes(imported)
      ) {
        errors.push(
          `@lipi-js/${pkg.name} tests import @lipi-js/${imported} without declaring it in package.json (dependencies or devDependencies)`,
        );
      }
    }

    const deps = [...pkg.lipiDeps].sort();
    const refs = [...pkg.tsReferences].sort();
    if (deps.join(',') !== refs.join(',')) {
      errors.push(
        `@lipi-js/${pkg.name}: tsconfig references [${refs.join(', ')}] do not match package.json dependencies [${deps.join(', ')}]`,
      );
    }
  }
  return errors;
}

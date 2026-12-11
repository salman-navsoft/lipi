import { describe, expect, it } from 'vitest';
import { findLayerViolations, type PackageInfo } from '../../tools/scripts/layers.ts';
import { lipiImports } from '../../tools/scripts/workspace.ts';

function pkg(name: string, lipiDeps: string[] = [], extra: Partial<PackageInfo> = {}): PackageInfo {
  return { name, lipiDeps, externalDeps: [], tsReferences: lipiDeps, importedLipi: [], ...extra };
}

const base = [
  pkg('reactivity'),
  pkg('di'),
  pkg('core', ['reactivity', 'di']),
  pkg('runtime', ['core']),
];

describe('findLayerViolations', () => {
  it('accepts dependencies on lower layers', () => {
    expect(findLayerViolations(base)).toEqual([]);
  });

  it('rejects upward dependencies', () => {
    const errors = findLayerViolations([
      ...base.slice(0, 2),
      pkg('core', ['runtime']),
      pkg('runtime'),
    ]);
    expect(errors).toEqual(['@lipijs/core (layer 1) must not depend on @lipijs/runtime (layer 2)']);
  });

  it('rejects same-layer dependencies unless explicitly allowed', () => {
    const forms = pkg('forms', ['http']);
    const http = pkg('http');
    const router = pkg('router', ['common']);
    const common = pkg('common');
    const errors = findLayerViolations([forms, http, router, common]);
    expect(errors).toEqual(['@lipijs/forms (layer 4) must not depend on @lipijs/http (layer 4)']);
  });

  it('rejects dependencies between compiler and runtime packages', () => {
    const errors = findLayerViolations([pkg('runtime', ['compiler-ast']), pkg('compiler-ast')]);
    expect(errors[0]).toContain('compiler and runtime packages are independent');
  });

  it('rejects backwards dependencies between compiler stages', () => {
    const errors = findLayerViolations([
      pkg('compiler-ast', ['compiler-parser']),
      pkg('compiler-parser'),
    ]);
    expect(errors[0]).toContain('only depend on earlier stages');
  });

  it('rejects third-party dependencies outside the allow-list', () => {
    const errors = findLayerViolations([pkg('reactivity', [], { externalDeps: ['lodash'] })]);
    expect(errors).toEqual([
      `@lipijs/reactivity has disallowed third-party dependency 'lodash' (ADR-015)`,
    ]);
    expect(findLayerViolations([pkg('compiler', [], { externalDeps: ['typescript'] })])).toEqual(
      [],
    );
  });

  it('rejects imports of undeclared @lipijs packages', () => {
    const errors = findLayerViolations([
      pkg('reactivity'),
      pkg('di', [], { importedLipi: ['reactivity'] }),
    ]);
    expect(errors).toEqual([
      '@lipijs/di imports @lipijs/reactivity without declaring it in package.json',
    ]);
  });

  it('lets tests use devDependencies but not undeclared packages', () => {
    const ok = pkg('compiler-optimizer', [], {
      testImportedLipi: ['compiler-parser'],
      lipiDevDeps: ['compiler-parser'],
    });
    expect(findLayerViolations([ok])).toEqual([]);
    const bad = pkg('compiler-optimizer', [], { testImportedLipi: ['compiler-parser'] });
    expect(findLayerViolations([bad])[0]).toContain('tests import @lipijs/compiler-parser');
  });

  it('rejects tsconfig references that drift from package.json', () => {
    const errors = findLayerViolations([
      pkg('reactivity'),
      pkg('di'),
      pkg('core', ['reactivity', 'di'], { tsReferences: ['reactivity'] }),
    ]);
    expect(errors[0]).toContain('tsconfig references [reactivity] do not match');
  });

  it('flags packages that have no layer assignment', () => {
    expect(findLayerViolations([pkg('mystery')])).toEqual([
      '@lipijs/mystery is not assigned to a layer in tools/scripts/layers.ts',
    ]);
  });
});

describe('lipiImports', () => {
  it('finds real imports, re-exports and dynamic imports, but not strings', () => {
    const text = [
      "import { a } from '@lipijs/core';",
      "import type { B } from '@lipijs/runtime/internal';",
      "export { c } from '@lipijs/di';",
      "const lazy = () => import('@lipijs/router');",
      "const generated = `import { x } from '@lipijs/common';`;",
      'const s = "from \'@lipijs/forms\'";',
    ].join('\n');
    expect(lipiImports('x.ts', text)).toEqual(['core', 'runtime', 'di', 'router']);
  });
});

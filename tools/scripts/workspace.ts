/** Reads workspace package metadata from disk. Used by the repo maintenance scripts. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import type { PackageInfo } from './layers.ts';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const PACKAGES_DIR = join(REPO_ROOT, 'packages');

interface Manifest {
  name: string;
  version: string;
  exports?: Record<string, unknown>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const TEST_FILE = /(?:\.spec\.ts|\.bench\.ts|\/test-utils\.ts)$/;

export function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function listPackageDirs(): string[] {
  return readdirSync(PACKAGES_DIR)
    .map((name) => join(PACKAGES_DIR, name))
    .filter((dir) => statSync(dir).isDirectory())
    .sort();
}

export function readManifest(dir: string): Manifest {
  return readJson(join(dir, 'package.json')) as Manifest;
}

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts'))
    .map((f) => join(dir, f));
}

/** `@lipi-js/*` package names referenced by real import/export declarations and import() calls. */
export function lipiImports(fileName: string, text: string): string[] {
  const found: string[] = [];
  const add = (specifier: string): void => {
    const m = /^@lipi-js\/([a-z0-9-]+)/.exec(specifier);
    if (m?.[1]) found.push(m[1]);
  };
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      add(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      add(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true));
  return found;
}

export function readPackageInfo(dir: string): PackageInfo {
  const manifest = readManifest(dir);
  const all = { ...manifest.dependencies, ...manifest.peerDependencies };
  const depNames = Object.keys(all);
  const tsconfig = readJson(join(dir, 'tsconfig.json')) as { references?: { path: string }[] };

  const importedLipi = new Set<string>();
  const testImportedLipi = new Set<string>();
  for (const file of listSourceFiles(join(dir, 'src'))) {
    const target = TEST_FILE.test(file) ? testImportedLipi : importedLipi;
    for (const name of lipiImports(file, readFileSync(file, 'utf8'))) target.add(name);
  }

  return {
    name: basename(dir),
    lipiDeps: depNames
      .filter((d) => d.startsWith('@lipi-js/'))
      .map((d) => d.slice('@lipi-js/'.length)),
    externalDeps: depNames.filter((d) => !d.startsWith('@lipi-js/')),
    tsReferences: (tsconfig.references ?? []).map((r) => basename(r.path)),
    importedLipi: [...importedLipi],
    testImportedLipi: [...testImportedLipi],
    lipiDevDeps: Object.keys(manifest.devDependencies ?? {})
      .filter((d) => d.startsWith('@lipi-js/'))
      .map((d) => d.slice('@lipi-js/'.length)),
  };
}

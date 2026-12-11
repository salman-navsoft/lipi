import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FRAMEWORKS_DIR = join(import.meta.dirname, '..');
export const APPS_DIR = join(FRAMEWORKS_DIR, 'apps');
export const RESULTS_DIR = join(FRAMEWORKS_DIR, 'results');

export interface Framework {
  /** Directory name under `apps/` and URL prefix. */
  readonly id: string;
  readonly name: string;
  /** The npm package whose installed version is reported (null: no library). */
  readonly versionPackage: string | null;
}

/** Every benchmark app. An app is used only if its directory exists. */
export const FRAMEWORKS: readonly Framework[] = [
  { id: 'vanilla', name: 'Vanilla JS', versionPackage: null },
  { id: 'lipi', name: 'LIPI', versionPackage: '@lipi-js/core' },
  { id: 'angular', name: 'Angular', versionPackage: '@angular/core' },
  { id: 'react', name: 'React', versionPackage: 'react' },
  { id: 'vue', name: 'Vue', versionPackage: 'vue' },
  { id: 'svelte', name: 'Svelte', versionPackage: 'svelte' },
  { id: 'solid', name: 'Solid', versionPackage: 'solid-js' },
];

export function appDir(framework: Framework): string {
  return join(APPS_DIR, framework.id);
}

export function availableFrameworks(): Framework[] {
  return FRAMEWORKS.filter((f) => existsSync(join(appDir(f), 'package.json')));
}

/** The version of the framework as installed for its benchmark app. */
export function frameworkVersion(framework: Framework): string {
  if (framework.versionPackage === null) return '—';
  const manifest = join(
    appDir(framework),
    'node_modules',
    framework.versionPackage,
    'package.json',
  );
  const { version } = JSON.parse(readFileSync(manifest, 'utf8')) as { version: string };
  return framework.versionPackage.startsWith('@lipi-js/') ? `${version} (workspace)` : version;
}

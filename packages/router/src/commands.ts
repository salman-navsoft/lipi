/**
 * Building URLs from link commands: `['/users', id]`, `['../edit']`,
 * `'details'`.
 */
import type { ActivatedRouteSnapshot } from './state.js';
import { normalizeQueryParams, UrlTree, type QueryParams } from './url.js';

/** How to combine the current query parameters with the new ones. */
export type QueryParamsHandling = 'merge' | 'preserve' | '';

/** Options for `Router.createUrlTree()` and `Router.navigate()`. */
export interface UrlCreationOptions {
  /**
   * Resolve relative commands against this route (its snapshot). Without it,
   * relative commands are resolved against the root.
   */
  readonly relativeTo?: { readonly snapshot: ActivatedRouteSnapshot } | null;
  readonly queryParams?: Readonly<Record<string, unknown>> | null;
  readonly fragment?: string | null;
  /** `preserve`: keep the current query; `merge`: add to it (null values remove keys). */
  readonly queryParamsHandling?: QueryParamsHandling | null;
}

function commandError(message: string): never {
  throw new Error(`LIPI-RT004: Invalid router link commands: ${message}`);
}

/** The route itself or, for routes that consumed no segments, its nearest ancestor that did. */
function normalize(route: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
  let r = route;
  while (r.url.length === 0 && r.parent !== null) r = r.parent;
  return r;
}

function segmentsUpTo(route: ActivatedRouteSnapshot): string[] {
  return route.pathFromRoot.flatMap((r) => r.url);
}

/**
 * Creates a UrlTree. Commands are strings, numbers or booleans. The first
 * command (and any after a leading run of `'..'` commands) is a path: it may
 * contain `/`, starts with `/` when absolute, and
 * its leading `..` go up one route each (a route may span several segments,
 * e.g. `users/:id`); later `..` in it remove one segment; `.` and empty
 * parts are ignored. Every later command is one segment, taken literally
 * (as in Angular): `['/files', 'a/b']` is `/files/a%2Fb`, so a parameter
 * value can't change the path.
 */
export function createUrlTree(
  current: UrlTree,
  commands: readonly unknown[],
  options: UrlCreationOptions = {},
): UrlTree {
  const parts: string[] = [];
  /** Segments from later commands, by index in `parts`: never interpreted. */
  const literal = new Set<number>();
  let absolute = false;
  for (const [index, command] of commands.entries()) {
    if (typeof command === 'number' || typeof command === 'boolean') {
      literal.add(parts.length);
      parts.push(String(command));
      continue;
    }
    if (typeof command !== 'string') {
      commandError(
        `the command at index ${index} is a${command === null ? ' null' : `n ${typeof command}`}; only strings and numbers are supported (no matrix parameters or outlet objects).`,
      );
    }
    // The first command, and those after a leading run of `..` / `.` commands
    // (`['..', '..', 'home']`), are paths.
    const isPath = commands.slice(0, index).every((c) => c === '..' || c === '.');
    if (isPath) {
      if (index === 0 && command.startsWith('/')) absolute = true;
      parts.push(...command.split('/'));
    } else {
      literal.add(parts.length);
      parts.push(command);
    }
  }

  let segments: string[] = [];
  let i = 0;
  if (!absolute && options.relativeTo) {
    let route = normalize(options.relativeTo.snapshot);
    segments = segmentsUpTo(route);
    // Leading '..' climb routes.
    for (; i < parts.length; i++) {
      const part = parts[i];
      if (literal.has(i)) break;
      if (part === '' || part === '.') continue;
      if (part !== '..') break;
      if (route.parent === null) commandError(`too many '..' (above the root).`);
      segments = segments.slice(0, segments.length - route.url.length);
      route = normalize(route.parent);
    }
  }
  for (; i < parts.length; i++) {
    const part = parts[i] as string;
    if (literal.has(i)) {
      if (part !== '') segments.push(part);
      continue;
    }
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (segments.length === 0) commandError(`too many '..' (above the root).`);
      segments.pop();
    } else {
      segments.push(part);
    }
  }

  let queryParams: QueryParams;
  const given = options.queryParams ?? {};
  switch (options.queryParamsHandling ?? '') {
    case 'preserve':
      queryParams = current.queryParams;
      break;
    case 'merge': {
      // null/undefined values in `given` remove keys (normalizeQueryParams drops them).
      queryParams = normalizeQueryParams({ ...current.queryParams, ...given });
      break;
    }
    default:
      queryParams = normalizeQueryParams(given);
  }
  return new UrlTree(segments, queryParams, options.fragment ?? null);
}

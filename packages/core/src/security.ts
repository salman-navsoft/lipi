/**
 * Security contexts, trusted values and Trusted Types (ADR-031).
 *
 * Bindings into dangerous DOM sinks are checked by context:
 * - **HTML** (`[innerHTML]`, `[srcdoc]`): sanitized with an allowlist;
 * - **URL** (`[href]`, `[src]`, …): `javascript:` and similar URLs are
 *   neutralized;
 * - **resource URL** (`<iframe [src]>`, `<script [src]>`, `<object [data]>`,
 *   …): can't be made safe by inspection, so a value must be explicitly
 *   trusted with `bypassSecurityTrustResourceUrl`.
 */
import { Injectable } from '@lipi-js/di';

/** The kind of DOM sink a value is bound into, which decides how it is checked. */
export type SecurityContext = 'html' | 'url' | 'resourceUrl';

const SAFE = Symbol('lipi.safeValue');

/** A value explicitly marked as safe for one context. Create with DomSanitizer. */
export interface SafeValue {
  readonly [SAFE]: { readonly context: SecurityContext; readonly value: string };
  /** The trusted string. */
  toString(): string;
}
/** HTML marked as trusted by `DomSanitizer.bypassSecurityTrustHtml()`. */
export interface SafeHtml extends SafeValue {
  readonly __brand: 'SafeHtml';
}
/** A URL marked as trusted by `DomSanitizer.bypassSecurityTrustUrl()`. */
export interface SafeUrl extends SafeValue {
  readonly __brand: 'SafeUrl';
}
/** A resource URL marked as trusted by `DomSanitizer.bypassSecurityTrustResourceUrl()`. */
export interface SafeResourceUrl extends SafeValue {
  readonly __brand: 'SafeResourceUrl';
}

function safe(context: SecurityContext, value: string): SafeValue {
  return Object.freeze({
    [SAFE]: Object.freeze({ context, value }),
    toString: () => value,
  });
}

/** The trusted string of a SafeValue for `context`; throws LIPI-R302 for another context. */
export function unwrapSafeValue(value: unknown, context: SecurityContext): string | null {
  if (typeof value !== 'object' || value === null || !(SAFE in value)) return null;
  const info = (value as SafeValue)[SAFE];
  if (info.context !== context) {
    throw new Error(
      `LIPI-R302: A value trusted for the '${info.context}' context was used in the '${context}' context. Trust it with the matching bypassSecurityTrust… method.`,
    );
  }
  return info.value;
}

// ---------------------------------------------------------------------------
// Trusted Types
// ---------------------------------------------------------------------------

interface TrustedTypePolicy {
  createHTML(input: string): unknown;
  createScriptURL(input: string): unknown;
}
interface TrustedTypesFactory {
  createPolicy(name: string, rules: Record<string, (s: string) => string>): TrustedTypePolicy;
}

let lipiPolicy: TrustedTypePolicy | null | undefined;
let bypassPolicy: TrustedTypePolicy | null | undefined;

function makePolicy(name: string): TrustedTypePolicy | null {
  const factory = (globalThis as { trustedTypes?: TrustedTypesFactory }).trustedTypes;
  if (factory === undefined) return null;
  try {
    return factory.createPolicy(name, {
      createHTML: (s) => s,
      createScriptURL: (s) => s,
    });
  } catch {
    // The page's CSP doesn't allow this policy name: values stay strings,
    // and the browser will block the sink (as the CSP intends).
    return null;
  }
}

/**
 * HTML the framework vouches for (its own compiled templates and sanitizer
 * output), as TrustedHTML where the browser supports Trusted Types.
 * Policy name: `lipi`.
 */
export function trustedHtml(html: string): string {
  if (lipiPolicy === undefined) lipiPolicy = makePolicy('lipi');
  return (lipiPolicy?.createHTML(html) ?? html) as string;
}

/** Values the application explicitly trusted (`bypassSecurityTrust…`). Policy: `lipi#unsafe-bypass`. */
export function bypassTrusted(value: string, context: SecurityContext): string {
  if (bypassPolicy === undefined) bypassPolicy = makePolicy('lipi#unsafe-bypass');
  if (bypassPolicy === null) return value;
  if (context === 'html') return bypassPolicy.createHTML(value) as string;
  if (context === 'resourceUrl') return bypassPolicy.createScriptURL(value) as string;
  return value;
}

// ---------------------------------------------------------------------------
// DomSanitizer
// ---------------------------------------------------------------------------

/**
 * Marks values as safe, bypassing LIPI's checks. Only use this for values
 * you control: a bypassed value goes into the DOM unchanged.
 *
 * ```ts
 * readonly video = inject(DomSanitizer).bypassSecurityTrustResourceUrl(
 *   `https://player.example.com/embed/${encodeURIComponent(id)}`,
 * );
 * ```
 */
@Injectable({ providedIn: 'root' })
export class DomSanitizer {
  bypassSecurityTrustHtml(value: string): SafeHtml {
    return safe('html', value) as SafeHtml;
  }
  bypassSecurityTrustUrl(value: string): SafeUrl {
    return safe('url', value) as SafeUrl;
  }
  bypassSecurityTrustResourceUrl(value: string): SafeResourceUrl {
    return safe('resourceUrl', value) as SafeResourceUrl;
  }
}

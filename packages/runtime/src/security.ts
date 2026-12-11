/**
 * Instructions for bindings into security-sensitive sinks (ADR-031). The
 * compiler wraps such bindings by context (see `securityContext` in
 * @lipi-js/compiler-analysis).
 */
import { sanitizeHtml } from '@lipi-js/core';
import {
  bypassTrusted,
  sanitizeSrcset as checkSrcset,
  trustedHtml,
  unwrapSafeValue,
} from '@lipi-js/core/internal';
import { str } from './helpers.js';

/**
 * `[innerHTML]` / `[srcdoc]`: sanitized HTML (or a SafeHtml value as is), as
 * TrustedHTML where the browser supports Trusted Types.
 */
export function sanitizeHtmlBinding(value: unknown): unknown {
  if (value === null || value === undefined) return '';
  const trusted = unwrapSafeValue(value, 'html');
  if (trusted !== null) return bypassTrusted(trusted, 'html');
  return trustedHtml(sanitizeHtml(str(value)));
}

/**
 * `<iframe [src]>`, `<script [src]>`, `<object [data]>`, …: only values
 * trusted with `bypassSecurityTrustResourceUrl` are allowed (LIPI-R301).
 */
export function sanitizeResourceUrl(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  const trusted = unwrapSafeValue(value, 'resourceUrl');
  if (trusted !== null) return bypassTrusted(trusted, 'resourceUrl');
  throw new Error(
    `LIPI-R301: Unsafe value in a resource URL context (it could load code): '${str(value)}'. Pass a value from DomSanitizer.bypassSecurityTrustResourceUrl() after checking it.`,
  );
}

/** `[srcset]`: each candidate URL is checked like `sanitizeUrl`. */
export function sanitizeSrcset(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  const trusted = unwrapSafeValue(value, 'url');
  return trusted ?? checkSrcset(str(value));
}

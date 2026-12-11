/**
 * @lipi-js/compiler-ast — template, expression and diagnostic node definitions
 * shared by every compiler stage. Workspace-internal (ADR-012).
 */
export * from './source.js';
export type * from './expression.js';
export * from './template.js';
export * from './diagnostic.js';
export * from './visit.js';

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

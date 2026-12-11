/**
 * @lipi/compiler-codegen — JavaScript generation for compiled templates and
 * CSS scoping for emulated encapsulation. Workspace-internal (ADR-012).
 */
export { generateTemplate, type GenerateOptions, type GeneratedTemplate } from './generate.js';
export { scopeCss } from './styles.js';

/** Version of this package. All @lipi/* packages are versioned in lockstep. */
export const VERSION = '0.0.0';

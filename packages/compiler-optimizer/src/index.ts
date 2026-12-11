/**
 * @lipi-js/compiler-optimizer — template AST passes before code generation.
 * Workspace-internal (ADR-012).
 */
export {
  collapseWhitespace,
  constantValue,
  flattenContainers,
  foldConstants,
  isConstant,
  mergeAdjacentText,
  mergeTextAcrossLets,
  optimizeTemplate,
  removeComments,
  type OptimizeOptions,
} from './optimize.js';

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

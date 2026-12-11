/**
 * @lipi/compiler-optimizer — template AST passes before code generation.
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

/** Version of this package. All @lipi/* packages are versioned in lockstep. */
export const VERSION = '0.0.0';

/**
 * @lipi-js/compiler-analysis — name resolution, component matching and template
 * checks (LIPI-2xxx). Workspace-internal (ADR-012).
 */
export {
  analyzeTemplate,
  collectContentSlots,
  securityContext,
  URL_PROPERTIES,
  type BindingSecurity,
  type AnalyzeOptions,
  type ComponentMeta,
  type LocalSymbol,
  type PipeMeta,
  type ScopeComponent,
  type ScopePipe,
  type TemplateAnalysis,
} from './analyze.js';
export {
  matchesSelector,
  parseSelector,
  SelectorError,
  stringifySelector,
  type CssSelector,
  type ElementDescription,
} from './selector.js';

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

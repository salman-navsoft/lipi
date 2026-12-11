/**
 * @lipi-js/compiler/internal — building blocks shared with `@lipi-js/language-service`.
 * Not public API: may change in any release.
 */
export { analyzeFile, type AnalyzedComponent, type FileAnalysis } from './compile.js';
export {
  augmentedOffset,
  augmentFile,
  bestMapping,
  generatedOffset,
  IGNORED_IN_BLOCKS,
  originalOffset,
  readable,
  type AugmentedFile,
  type InsertedBlock,
  type Mapping,
} from './type-check.js';

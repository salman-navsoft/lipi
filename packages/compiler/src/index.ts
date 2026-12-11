/**
 * @lipi-js/compiler — public entry point of the LIPI template compiler.
 *
 * - `lipi()`: the Vite plugin applications use.
 * - `compileFile()`: compile one TypeScript module (used by the plugin).
 * - `parseTemplate()` / `formatDiagnostic()`: template parsing and errors.
 * - `checkProject()`: type-check a project, templates included (`lipi check`).
 */
export { lipi, readPackageMetadataFile, type LipiPluginOptions } from './vite.js';
export { extractPackageMetadata, type PackageMetadata } from './component-source.js';
export {
  compileFile,
  type CompileOptions,
  type CompileResult,
  type CompilerDiagnostic,
  type CompilerHost,
} from './compile.js';
export {
  parseExpression,
  parseTemplate,
  type ExpressionMode,
  type ParsedTemplate,
  type ParseTemplateOptions,
} from '@lipi-js/compiler-parser';
export { formatDiagnostic } from './format.js';
export {
  checkProject,
  TEMPLATE_TYPE_ERROR,
  type CheckProjectOptions,
  type CheckProjectResult,
} from './type-check.js';
export {
  SourceFile,
  hasErrors,
  walkExpression,
  walkTemplate,
  type AnyTemplateNode,
  type Diagnostic,
  type Expression,
  type SourceLocation,
  type Span,
  type TemplateNode,
} from '@lipi-js/compiler-ast';

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

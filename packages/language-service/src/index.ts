/**
 * @lipi-js/language-service — editor support for LIPI templates.
 *
 * - `LanguageService`: diagnostics, hover, definition and completion for one project.
 * - `startServer()`: the same over the Language Server Protocol
 *   (the `lipi-language-server` command runs it on stdio).
 */
export {
  LanguageService,
  type CompletionItem,
  type DefinitionLocation,
  type HoverInfo,
  type LanguageServiceOptions,
  type ServiceDiagnostic,
} from './service.js';
export { LineMap, startServer, type Position, type Range, type ServerOptions } from './server.js';
export { VERSION } from './version.js';

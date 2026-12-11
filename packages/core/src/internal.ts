/**
 * @lipi-js/core/internal — used by `@lipi-js/runtime`, the compiler output and other
 * LIPI packages. Not part of the public API: it may change in any release.
 */
export {
  COMPONENT_DEF,
  DEFINITION_VERSION,
  defineComponent,
  getComponentDef,
  requireComponentDef,
  setComponentDef,
  type CompiledTemplate,
  type ComponentDef,
  type ComponentRenderFn,
  type RenderContext,
  type StyleSource,
  type TemplateSource,
} from './definition.js';
export {
  defineDirective,
  definePipe,
  DIRECTIVE_DEF,
  getDirectiveDef,
  getPipeDef,
  PIPE_DEF,
  requireDirectiveDef,
  requirePipeDef,
  setDirectiveDef,
  setPipeDef,
  type DirectiveDef,
  type PipeDef,
} from './directive.js';
export {
  createDirectiveInstance,
  type InstanceDef,
  createComponentInstance,
  type ComponentHandle,
  type CreateComponentOptions,
} from './instance.js';
export {
  matchesSelector,
  parseSelector,
  SelectorError,
  stringifySelector,
  type AttributeCondition,
  type CssSelector,
  type ElementDescription,
  type SimpleSelector,
} from './selector.js';
export { HOST_COMPONENT, type HostComponent } from './refs.js';
export { bypassTrusted, trustedHtml, unwrapSafeValue } from './security.js';
export { sanitizeSrcset, sanitizeUrlValue } from './html-sanitizer.js';
export { escapeForScript, TRANSFER_STATE_ID } from './transfer-state.js';

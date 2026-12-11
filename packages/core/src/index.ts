/**
 * @lipi-js/core — the main import for LIPI application code.
 *
 * Framework integration APIs (definitions, instance creation, selector
 * matching) live in `@lipi-js/core/internal` and are not part of the stable API.
 */

// Components
export { Component } from './component.js';
export { isComponent } from './definition.js';
export { markForCheck } from './instance.js';
export {
  Directive,
  Pipe,
  type DirectiveMetadata,
  type PipeMetadata,
  type PipeTransform,
} from './directive.js';
export { ElementRef, EmbeddedViewRef, TemplateRef, ViewContainerRef } from './refs.js';
export {
  ViewEncapsulation,
  type ComponentImport,
  type ComponentMetadata,
  type Type,
} from './metadata.js';

// Inputs & outputs
export {
  input,
  model,
  output,
  type InputOptions,
  type InputOptionsWithTransform,
  type InputSignal,
  type InputSignalWithTransform,
  type ModelSignal,
  type OutputEmitterRef,
  type OutputOptions,
  type OutputSubscription,
} from './io.js';

// Lifecycle
export type {
  AfterViewInit,
  OnChanges,
  OnDestroy,
  OnInit,
  SimpleChange,
  SimpleChanges,
} from './lifecycle.js';

// Security: trusted values and the HTML sanitizer
export {
  DomSanitizer,
  type SafeHtml,
  type SafeResourceUrl,
  type SafeUrl,
  type SafeValue,
  type SecurityContext,
} from './security.js';
export { sanitizeHtml } from './html-sanitizer.js';

// Platform: stability, server/browser, transferred state
export { PLATFORM, REQUEST_URL, RESPONSE_INIT, type ServerResponseInit } from './platform.js';
export { PendingTasks } from './pending-tasks.js';
export { makeStateKey, TransferState, type StateKey } from './transfer-state.js';

// Dependency injection (re-exported from @lipi-js/di)
export {
  createEnvironmentInjector,
  DestroyRef,
  forwardRef,
  inject,
  Injectable,
  InjectionToken,
  Injector,
  runInInjectionContext,
  type AbstractType,
  type ClassProvider,
  type ExistingProvider,
  type FactoryProvider,
  type InjectableOptions,
  type InjectOptions,
  type InjectorOptions,
  type Provider,
  type ProviderToken,
  type ValueProvider,
} from '@lipi-js/di';

// Reactivity (re-exported so apps import everything from @lipi-js/core)
export {
  batch,
  computed,
  effect,
  isSignal,
  resource,
  signal,
  untracked,
  type CreateComputedOptions,
  type CreateEffectOptions,
  type CreateSignalOptions,
  type EffectCleanupRegisterFn,
  type EffectRef,
  type ResourceLoaderParams,
  type ResourceOptions,
  type ResourceRef,
  type ResourceStatus,
  type Signal,
  type ValueEqualityFn,
  type WritableSignal,
} from '@lipi-js/reactivity';

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

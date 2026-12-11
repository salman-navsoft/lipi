/**
 * @lipi-js/di — hierarchical dependency injection. Usually imported through
 * `@lipi-js/core`.
 */
export {
  createEnvironmentInjector,
  DestroyRef,
  forwardRef,
  getCurrentInjector,
  inject,
  Injectable,
  InjectionToken,
  Injector,
  resolveForwardRef,
  runInInjectionContext,
  tokenName,
  type AbstractType,
  type ClassProvider,
  type ExistingProvider,
  type FactoryProvider,
  type InjectableOptions,
  type InjectOptions,
  type InjectorOptions,
  type Provider,
  type ProviderToken,
  type Type,
  type ValueProvider,
} from './injector.js';

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

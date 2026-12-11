/**
 * @lipi-js/reactivity — fine-grained reactive engine.
 *
 * Public API. Runtime integration hooks live in `@lipi-js/reactivity/internal`
 * and are not part of the stable API.
 */
export {
  isSignal,
  type CreateComputedOptions,
  type CreateSignalOptions,
  type Signal,
  type ValueEqualityFn,
  type WritableSignal,
} from './api.js';
export { signal } from './signal.js';
export { computed } from './computed.js';
export {
  effect,
  type CreateEffectOptions,
  type EffectCleanupRegisterFn,
  type EffectRef,
} from './effect.js';
export { untracked } from './untracked.js';
export { batch } from './scheduler.js';
export {
  resource,
  type ResourceLoaderParams,
  type ResourceOptions,
  type ResourceRef,
  type ResourceStatus,
} from './resource.js';

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

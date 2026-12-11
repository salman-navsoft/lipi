/**
 * @lipi-js/reactivity/internal — hooks used by `@lipi-js/runtime` and other LIPI
 * packages. Not part of the public API: it may change in any release.
 */
export { SIGNAL } from './api.js';
export {
  Owner,
  addCleanup,
  addDisposeHook,
  createOwner,
  disposeOwner,
  getActiveOwner,
  runWithOwner,
} from './owner.js';
export { MAX_FLUSH_PASSES } from './scheduler.js';

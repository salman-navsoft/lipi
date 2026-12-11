/**
 * @lipi-js/platform-server — renders LIPI applications to HTML on the server
 * (Node), with markers for hydration in the browser.
 */
export { renderApplication, type RenderApplicationOptions, type RenderResult } from './render.js';
export {
  parseDocument,
  parseFragment,
  serializeNode,
  ServerDocument,
  ServerElement,
  ServerNode,
  type SerializeOptions,
} from './dom.js';

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

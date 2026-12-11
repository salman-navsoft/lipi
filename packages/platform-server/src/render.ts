/**
 * Server rendering: `renderApplication(App, { url })` → HTML.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  createEnvironmentInjector,
  PendingTasks,
  PLATFORM,
  REQUEST_URL,
  RESPONSE_INIT,
  TransferState,
  type Provider,
  type ServerResponseInit,
  type Type,
} from '@lipi-js/core';
import { requireComponentDef, TRANSFER_STATE_ID } from '@lipi-js/core/internal';
import { createOwner, disposeOwner } from '@lipi-js/reactivity/internal';
import { createComponent, SERVER_HOOKS, type ServerHooks } from '@lipi-js/runtime';
import {
  COMMENT_NODE,
  parseDocument,
  serializeNode,
  ServerCharacterData,
  type ServerDocument,
  type ServerNode,
} from './dom.js';

const active = new AsyncLocalStorage<ServerDocument>();
const TEMPLATE_CACHE = {};
let installed = false;

/**
 * Makes `globalThis.document` the document of the render running in the
 * current async context (and whatever it was before, elsewhere). Renders
 * can run concurrently.
 */
function installDocument(): void {
  if (installed) return;
  installed = true;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const fallback = (): unknown => (previous?.get ? previous.get.call(globalThis) : previous?.value);
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    enumerable: previous?.enumerable ?? true,
    get: () => active.getStore() ?? fallback(),
    set: (value: unknown) => {
      if (previous?.set) previous.set.call(globalThis, value);
      else
        Object.defineProperty(globalThis, 'document', {
          value,
          configurable: true,
          writable: true,
        });
    },
  });
}

/** Options for `renderApplication()`. */
export interface RenderApplicationOptions {
  /** The URL to render: path and query, e.g. `/users/1?tab=info`. */
  readonly url: string;
  /**
   * The page: usually the built `index.html`. It must contain an element
   * matching the root component's selector. Default: a minimal page.
   */
  readonly document?: string;
  readonly providers?: readonly Provider[];
  /** Inputs of the root component. */
  readonly inputs?: Readonly<Record<string, unknown>>;
  /** Maximum time to wait for pending work (navigation, HTTP), in ms. Default: 10000. */
  readonly timeout?: number;
}

/** The result of `renderApplication()`: the page's HTML and the HTTP status and headers. */
export interface RenderResult {
  readonly html: string;
  /** 200 unless the app set another status (RESPONSE_INIT), e.g. 404 or a redirect. */
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
}

/**
 * Renders the application for one request. Waits until the application is
 * stable (no navigation or HTTP request pending), then serializes the page
 * with hydration markers and transferred state.
 */
export async function renderApplication<T extends object>(
  type: Type<T>,
  options: RenderApplicationOptions,
): Promise<RenderResult> {
  installDocument();
  const def = requireComponentDef(type);
  const shell =
    options.document ??
    `<!doctype html><html><head></head><body><${def.hostTagName ?? 'lipi-root'}></${def.hostTagName ?? 'lipi-root'}></body></html>`;
  const doc = parseDocument(shell);
  let nextId = 0;
  const viewStarts = new Map<ServerNode, number[]>();
  /** The id of an anchor comment, assigned on first use (`lipi:a<n>`). */
  const anchorId = (anchor: Node): number | null => {
    if (!(anchor instanceof ServerCharacterData) || anchor.nodeType !== COMMENT_NODE) return null;
    const m = /^lipi:a(\d+)$/.exec(anchor.data);
    if (m) return Number(m[1]);
    const id = ++nextId;
    anchor.data = `lipi:a${String(id)}`;
    return id;
  };
  const hooks: ServerHooks = {
    viewStart: (first, anchor) => {
      const id = anchorId(anchor);
      if (id === null) return;
      const node = first as unknown as ServerNode;
      viewStarts.set(node, [...(viewStarts.get(node) ?? []), id]);
    },
    markHost: (host) => {
      host.setAttribute('lipi-h', '');
    },
    projectionSlot: (host, slot, anchor) => {
      const id = anchorId(anchor);
      if (id === null) return;
      const slots = (host.getAttribute('lipi-p') ?? '').split(',');
      slots[slot] = String(id);
      host.setAttribute('lipi-p', slots.join(','));
    },
    cacheKey: TEMPLATE_CACHE,
  };
  (doc as unknown as Record<symbol, ServerHooks>)[SERVER_HOOKS] = hooks;

  const response: ServerResponseInit = { status: 200, headers: {} };
  return active.run(doc, async () => {
    const injector = createEnvironmentInjector(
      [
        ...(options.providers ?? []),
        { provide: PLATFORM, useValue: 'server' },
        { provide: REQUEST_URL, useValue: options.url },
        { provide: RESPONSE_INIT, useValue: response },
      ],
      null,
      { isRoot: true, name: 'root' },
    );
    const owner = createOwner(null);
    try {
      const selector = def.selector;
      const host = selector === null ? null : doc.querySelector(selector);
      if (host === null) {
        throw new Error(
          `LIPI-S010: The page has no element matching '${selector ?? '(no selector)'}' to render '${def.name}' into.`,
        );
      }
      host.textContent = '';
      createComponent(type, {
        host: host as unknown as Element,
        injector,
        parentOwner: owner,
        inputs: options.inputs ?? {},
      });
      const timeout = options.timeout ?? 10_000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        injector.get(PendingTasks).whenStable(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new Error(
                `LIPI-S011: '${options.url}' did not finish rendering within ${String(timeout)} ms (a navigation or request is still pending).`,
              ),
            );
          }, timeout);
        }),
      ]).finally(() => {
        clearTimeout(timer);
      });
      const state = injector.get(TransferState);
      if (!state.isEmpty) {
        const script = doc.createElement('script');
        script.setAttribute('id', TRANSFER_STATE_ID);
        script.setAttribute('type', 'application/json');
        script.appendChild(doc.createTextNode(state.toJson()));
        doc.body.appendChild(script);
      }
      const html = serializeNode(doc, {
        preserveText: true,
        before: (node) => (viewStarts.get(node) ?? []).map((id) => `lipi:v${String(id)}`),
      });
      return { html, status: response.status, headers: { ...response.headers } };
    } finally {
      try {
        disposeOwner(owner);
      } finally {
        injector.destroy();
      }
    }
  });
}

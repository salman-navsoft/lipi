/**
 * Hooks for server rendering and client hydration (ADR-030). The runtime
 * only calls them; the implementations live in @lipi-js/platform-server
 * (recording where views go) and @lipi-js/hydration (claiming server nodes),
 * so applications without SSR don't ship that code.
 */
import { InjectionToken } from '@lipi-js/core';

/** Where a view's nodes go, so hydration can find them. */
export type ViewPlace =
  | { readonly kind: 'anchor'; readonly anchor: Node }
  | { readonly kind: 'host'; readonly host: Element; readonly root: Node }
  | { readonly kind: 'projection'; readonly host: Element; readonly slot: number };

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

/** A client hydration implementation (provided by `provideClientHydration()`). */
export interface ClientHydration {
  /** Starts hydrating `root`; false when `root` wasn't rendered by the server. */
  start(root: Element, report: (message: string) => void): boolean;
  /** Ends the session, removing server nodes nobody claimed. */
  finish(): void;
  beginView(place: ViewPlace | undefined, what: string): void;
  endView(): void;
  /** The server's nodes for a template instance, or null to clone the template. */
  claimTemplate(content: DocumentFragment): Node | null;
  setNextPlace(place: ViewPlace | null): void;
  claimHostAfter(anchor: Element, tagName: string): Element | null;
  hasServerStyle(root: ParentNode, key: string): boolean;
}

/**
 * Token for the client hydration implementation, provided by `provideClientHydration()`.
 * When `bootstrapApplication()` finds it, the server-rendered DOM is reused instead of replaced.
 */
export const CLIENT_HYDRATION = new InjectionToken<ClientHydration>('CLIENT_HYDRATION');

/** The implementation of the running session, if any. */
let client: ClientHydration | null = null;

/** Starts a session with `impl`; false (no session) when `root` wasn't server-rendered. */
export function startHydration(
  impl: ClientHydration,
  root: Element,
  report: (message: string) => void = (message) => {
    console.warn(message);
  },
): boolean {
  if (!impl.start(root, report)) return false;
  client = impl;
  return true;
}

/** Ends the running hydration session, if any, removing server nodes nobody claimed. */
export function finishHydration(): void {
  const c = client;
  client = null;
  c?.finish();
}

/** Whether a client hydration session is running. */
export function isHydrating(): boolean {
  return client !== null;
}

export function beginView(place: ViewPlace | undefined, what: string): void {
  client?.beginView(place, what);
}

export function endView(): void {
  client?.endView();
}

export function claimTemplate(content: DocumentFragment): Node | null {
  return client === null ? null : client.claimTemplate(content);
}

/** For ViewContainerRef: the place of the view the next renderView creates. */
export function setNextPlace(place: ViewPlace | null): void {
  client?.setNextPlace(place);
}

/** A server-rendered component host after `anchor` (RouterOutlet), if hydrating. */
export function claimHostAfter(anchor: Element, tagName: string): Element | null {
  return client === null ? null : client.claimHostAfter(anchor, tagName);
}

/** Whether a component's styles are already in the page (from the server). */
export function hasServerStyle(root: ParentNode, key: string): boolean {
  return client !== null && client.hasServerStyle(root, key);
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

/** Installed on the server document by @lipi-js/platform-server. */
export const SERVER_HOOKS = Symbol.for('lipi.serverHooks');

/** Hooks the server document provides so the runtime can record hydration information. */
export interface ServerHooks {
  /** A view inserted before `anchor` starts with `first`. */
  viewStart(first: Node, anchor: Node): void;
  /** `host` is a component host. */
  markHost(host: Element): void;
  /** The content of `<ng-content>` slot `slot` of `host` goes before `anchor`. */
  projectionSlot(host: Element, slot: number, anchor: Node): void;
  /** Shared by all server documents: templates are parsed once, not per request. */
  readonly cacheKey: object;
}

export function serverHooks(): ServerHooks | null {
  if (typeof document === 'undefined') return null;
  return (document as unknown as Record<symbol, ServerHooks | undefined>)[SERVER_HOOKS] ?? null;
}

/** True while rendering on the server. */
export function isServerRendering(): boolean {
  return serverHooks() !== null;
}

export function recordViewStart(first: Node, anchor: Node): void {
  serverHooks()?.viewStart(first, anchor);
}

export function markHost(host: Element): void {
  serverHooks()?.markHost(host);
}

export function recordProjectionSlot(host: Element, slot: number, anchor: Node): void {
  serverHooks()?.projectionSlot(host, slot, anchor);
}

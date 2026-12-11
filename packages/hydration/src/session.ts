/**
 * The client hydration session (ADR-030): claims server-rendered nodes
 * instead of cloning templates. Installed by `provideClientHydration()`.
 *
 * The server marks dynamic content: block, container and `<ng-content>`
 * anchors are comments `lipi:a<n>`; each view inserted before anchor n
 * starts with `lipi:v<n>`; component hosts carry `lipi-h` (and `lipi-p`
 * with the anchors of their slots); empty and adjacent text nodes are kept
 * with `lipi:t` / `lipi:s`. Claims are keyed by these markers, not by call
 * order, so views rendered later (after navigation or data loading) still
 * find their nodes while the session is open.
 */
import type { ClientHydration, ViewPlace } from '@lipi-js/runtime';

const TEXT_NODE = 3;
const COMMENT_NODE = 8;
const ELEMENT_NODE = 1;
const ANCHOR = /^lipi:a(\d+)$/;
const VIEW = /^lipi:v(\d+)$/;

function commentData(node: Node): string | null {
  return node.nodeType === COMMENT_NODE ? (node as Comment).data : null;
}

/** The id of a server anchor comment (`lipi:a<n>`), or null. */
function readAnchorId(anchor: Node): number | null {
  const data = commentData(anchor);
  const m = data === null ? null : ANCHOR.exec(data);
  return m ? Number(m[1]) : null;
}

interface ClaimContext {
  /** Server nodes for this view, in order (template top-level nodes). */
  readonly candidates: Node[];
  next: number;
  readonly what: string;
  failed: boolean;
}

interface Session {
  readonly root: Element;
  readonly anchors: Map<number, Comment>;
  /** Extracted view ranges per anchor id, in order. */
  readonly ranges: Map<number, Node[][]>;
  /** How many ranges of each anchor were handed out. */
  readonly used: Map<number, number>;
  readonly claimedHosts: Set<Element>;
  /**
   * Server component hosts that followed a claimed node but aren't part of
   * a template (a routed component after its outlet), keyed by that node.
   */
  readonly hostsAfter: Map<Node, Element>;
  readonly stack: (ClaimContext | null)[];
  readonly report: (message: string) => void;
}

let session: Session | null = null;
/** A place set for the next renderView (ViewContainerRef → TemplateRef). */
let nextPlace: ViewPlace | null = null;

/** Walks a subtree, including open shadow roots. */
function walk(node: Node, visit: (n: Node) => void): void {
  for (let c = node.firstChild; c !== null;) {
    const next = c.nextSibling;
    visit(c);
    if (c.parentNode !== null) walk(c, visit);
    const shadow = c.nodeType === ELEMENT_NODE ? (c as Element).shadowRoot : null;
    if (shadow) walk(shadow, visit);
    c = next;
  }
}

/**
 * Starts hydrating the server-rendered content of `root` (the application
 * host). Returns false (and does nothing) when `root` wasn't rendered by
 * the server.
 */
function start(root: Element, report: (message: string) => void): boolean {
  if (!root.hasAttribute('lipi-h')) return false;
  const anchors = new Map<number, Comment>();
  walk(root, (n) => {
    const data = commentData(n);
    if (data === null) return;
    if (data === 'lipi:t') {
      n.parentNode?.replaceChild(document.createTextNode(''), n);
    } else if (data === 'lipi:s') {
      n.parentNode?.removeChild(n);
    } else {
      const m = ANCHOR.exec(data);
      if (m) anchors.set(Number(m[1]), n as Comment);
    }
  });
  session = {
    root,
    anchors,
    ranges: new Map(),
    used: new Map(),
    claimedHosts: new Set(),
    hostsAfter: new Map(),
    stack: [],
    report,
  };
  return true;
}

/**
 * Ends the session: removes server nodes nobody claimed (views the client
 * didn't render, routed hosts of other routes) and the markers.
 */
function finish(): void {
  const s = session;
  if (s === null) return;
  session = null;
  for (const id of s.anchors.keys()) if (!s.ranges.has(id)) extractFromAnchor(s, id);
  for (const list of s.ranges.values())
    for (const range of list) for (const n of range) n.parentNode?.removeChild(n);
  const stale: Element[] = [];
  walk(s.root, (n) => {
    if (n.nodeType !== ELEMENT_NODE) {
      const data = commentData(n);
      if (data !== null && VIEW.test(data)) n.parentNode?.removeChild(n);
      else if (data !== null && ANCHOR.test(data)) (n as Comment).data = '';
      return;
    }
    const el = n as Element;
    if (el.hasAttribute('lipi-h') && !s.claimedHosts.has(el) && el !== s.root) stale.push(el);
    el.removeAttribute('lipi-p');
  });
  for (const el of stale) el.remove();
  walk(s.root, (n) => {
    if (n.nodeType === ELEMENT_NODE) (n as Element).removeAttribute('lipi-h');
  });
  s.root.removeAttribute('lipi-h');
  s.root.removeAttribute('lipi-p');
}

/**
 * Splits a list of sibling nodes into template nodes and view ranges. Each
 * `lipi:v<n>` marker starts a range for anchor n that runs to the next
 * marker of n or to the anchor. Ranges are detached and stored; markers are
 * removed. Returns the remaining (template) nodes.
 */
function splitRanges(s: Session, nodes: readonly Node[]): Node[] {
  const out: Node[] = [];
  let current: { id: number; nodes: Node[] } | null = null;
  const close = (): void => {
    if (current === null) return;
    const list = s.ranges.get(current.id) ?? [];
    list.push(current.nodes);
    s.ranges.set(current.id, list);
    for (const n of current.nodes) n.parentNode?.removeChild(n);
    current = null;
  };
  for (const n of nodes) {
    const data = commentData(n);
    const v = data === null ? null : VIEW.exec(data);
    if (v) {
      close();
      current = { id: Number(v[1]), nodes: [] };
      n.parentNode?.removeChild(n);
      continue;
    }
    const a = data === null ? null : ANCHOR.exec(data);
    if (current !== null && a && Number(a[1]) === current.id) {
      close();
      out.push(n);
      continue;
    }
    if (current !== null) current.nodes.push(n);
    else out.push(n);
  }
  close();
  return out;
}

function extractFromAnchor(s: Session, id: number): void {
  const anchor = s.anchors.get(id);
  const parent = anchor?.parentNode;
  if (!anchor || !parent) {
    if (!s.ranges.has(id)) s.ranges.set(id, []);
    return;
  }
  splitRanges(s, Array.from(parent.childNodes));
  if (!s.ranges.has(id)) s.ranges.set(id, []);
}

/** The next unclaimed range of anchor `id`, or null. */
function takeRange(s: Session, id: number): Node[] | null {
  if (!s.ranges.has(id)) extractFromAnchor(s, id);
  const list = s.ranges.get(id) ?? [];
  const i = s.used.get(id) ?? 0;
  s.used.set(id, i + 1);
  const range = list[i] ?? null;
  if (range !== null) list[i] = []; // claimed: not removed at the end
  return range;
}

function isLipiStyle(n: Node): boolean {
  return n.nodeType === ELEMENT_NODE && (n as Element).hasAttribute('data-lipi-style');
}

function contextFor(s: Session, place: ViewPlace, what: string): ClaimContext | null {
  let nodes: Node[] | null = null;
  switch (place.kind) {
    case 'host':
      if (!place.host.hasAttribute('lipi-h') || s.claimedHosts.has(place.host)) return null;
      s.claimedHosts.add(place.host);
      nodes = Array.from(place.root.childNodes).filter((n) => !isLipiStyle(n));
      break;
    case 'anchor': {
      const id = readAnchorId(place.anchor);
      nodes = id === null ? null : takeRange(s, id);
      break;
    }
    case 'projection': {
      const id = Number((place.host.getAttribute('lipi-p') ?? '').split(',')[place.slot] ?? NaN);
      nodes = Number.isNaN(id) ? null : takeRange(s, id);
      break;
    }
  }
  if (nodes === null) return null;
  return { candidates: splitRanges(s, nodes), next: 0, what, failed: false };
}

/** Called by renderView around a view's render function. */
function beginView(place: ViewPlace | undefined, what: string): void {
  const p = place ?? nextPlace;
  nextPlace = null;
  const s = session;
  if (s === null) return;
  s.stack.push(p ? contextFor(s, p, what) : null);
}

function endView(): void {
  const s = session;
  const ctx = s?.stack.pop() ?? null;
  if (s === null || ctx === null || ctx.failed) return;
  // Server nodes the view's templates didn't claim.
  const leftovers = ctx.candidates.slice(ctx.next);
  for (const [i, n] of leftovers.entries()) {
    const before = ctx.candidates[ctx.next + i - 1];
    if (
      n.nodeType === ELEMENT_NODE &&
      (n as Element).hasAttribute('lipi-h') &&
      before !== undefined
    ) {
      s.hostsAfter.set(before, n as Element);
    } else if (!(n.nodeType === TEXT_NODE && (n as Text).data === '')) {
      s.report(
        `LIPI-R202: Hydration found extra server-rendered ${describe(n)} in ${ctx.what}; it was removed.`,
      );
    }
    n.parentNode?.removeChild(n);
  }
}

/** For ViewContainerRef: the place of the view the next renderView creates. */
function setNextPlace(place: ViewPlace | null): void {
  nextPlace = session === null ? null : place;
}

/** Client: a server-rendered component host after `anchor` (RouterOutlet), if any. */
function claimHostAfter(anchor: Element, tagName: string): Element | null {
  const s = session;
  if (s === null) return null;
  const setAside = s.hostsAfter.get(anchor);
  if (setAside !== undefined) {
    s.hostsAfter.delete(anchor);
    return setAside.localName === tagName.toLowerCase() ? setAside : null;
  }
  for (let n = anchor.nextSibling; n !== null; n = n.nextSibling) {
    if (n.nodeType !== ELEMENT_NODE) continue;
    const el = n as Element;
    if (
      el.hasAttribute('lipi-h') &&
      !s.claimedHosts.has(el) &&
      el.localName === tagName.toLowerCase()
    )
      return el;
    return null;
  }
  return null;
}

function isHost(n: Node | undefined): n is Element {
  return n !== undefined && n.nodeType === ELEMENT_NODE && (n as Element).hasAttribute('lipi-h');
}

/** A server component host the template doesn't have here: a routed component after its outlet. */
function isExtraHost(n: Node | undefined, expected: Node | undefined): n is Element {
  return (
    isHost(n) &&
    (expected === undefined ||
      expected.nodeType !== ELEMENT_NODE ||
      (expected as Element).localName !== n.localName)
  );
}

/** Detaches an extra host and remembers it for the node before it (its outlet). */
function setAside(s: Session, host: Element, before: Node | null): void {
  if (before !== null) s.hostsAfter.set(before, host);
  host.parentNode?.removeChild(host);
}

type Alignment = { readonly nodes: Node[]; readonly next: number } | { readonly problem: string };

/**
 * Matches template nodes to server nodes from `start`, skipping (and
 * setting aside) extra component hosts. With `whole`, the server list must
 * end with the template's nodes (child lists); otherwise more nodes may
 * follow (a view's top-level nodes, claimed by several templates).
 */
function align(
  s: Session,
  template: readonly Node[],
  server: readonly Node[],
  start: number,
  whole: boolean,
): Alignment {
  const nodes: Node[] = [];
  let j = start;
  let previous: Node | null = start > 0 ? (server[start - 1] ?? null) : null;
  for (const t of template) {
    while (isExtraHost(server[j], t)) {
      setAside(s, server[j] as Element, previous);
      j++;
    }
    const n = server[j];
    if (n === undefined)
      return {
        problem: `the server rendered fewer nodes than the template has (${describe(t)} is missing)`,
      };
    const problem = sameStructure(s, t, n);
    if (problem !== null) return { problem };
    nodes.push(n);
    previous = n;
    j++;
  }
  // Extra hosts right after the last node (an outlet at the end).
  while (isExtraHost(server[j], undefined)) {
    setAside(s, server[j] as Element, previous);
    j++;
  }
  if (whole && j < server.length) {
    return { problem: `the server rendered extra ${describe(server[j] as Node)}` };
  }
  return { nodes, next: j };
}

/** Same structure: node types, element names and child lists (not inside hosts). */
function sameStructure(s: Session, template: Node, server: Node): string | null {
  if (template.nodeType !== server.nodeType) {
    return `expected ${describe(template)}, found ${describe(server)}`;
  }
  if (template.nodeType !== ELEMENT_NODE) return null;
  const t = template as Element;
  const el = server as Element;
  if (t.localName !== el.localName) return `expected <${t.localName}>, found <${el.localName}>`;
  if (el.hasAttribute('lipi-h')) return null; // a component: checked when it renders
  const result = align(
    s,
    Array.from(t.childNodes),
    splitRanges(s, Array.from(el.childNodes)),
    0,
    true,
  );
  return 'problem' in result ? `in <${t.localName}>: ${result.problem}` : null;
}

function describe(n: Node): string {
  if (n.nodeType === ELEMENT_NODE) return `<${(n as Element).localName}>`;
  if (n.nodeType === TEXT_NODE) return 'text';
  if (n.nodeType === COMMENT_NODE) return 'a comment';
  return `node type ${String(n.nodeType)}`;
}

/**
 * Called by `template()`: the server nodes for a template instance in the
 * current view, or null to clone the template as usual (no session, no
 * place, or a mismatch; mismatching server nodes are removed).
 */
function claimTemplate(content: DocumentFragment): Node | null {
  const s = session;
  const ctx = s?.stack[s.stack.length - 1] ?? null;
  if (s === null || ctx === null || ctx.failed) return null;
  const result = align(s, Array.from(content.childNodes), ctx.candidates, ctx.next, false);
  if ('problem' in result) {
    ctx.failed = true;
    for (const n of ctx.candidates.slice(ctx.next)) n.parentNode?.removeChild(n);
    s.report(
      `LIPI-R201: Hydration mismatch in ${ctx.what}: ${result.problem}. The server-rendered nodes were replaced by a client render.`,
    );
    return null;
  }
  ctx.next = result.next;
  const nodes = result.nodes;
  if (nodes.length === 1) {
    const node = nodes[0] as Node;
    node.parentNode?.removeChild(node);
    return node;
  }
  const fragment = document.createDocumentFragment();
  for (const n of nodes) fragment.appendChild(n);
  return fragment;
}

/** Client: whether a component's global styles are already in the page (from the server). */
function hasServerStyle(root: ParentNode, key: string): boolean {
  return root.querySelector(`style[data-lipi-style="${key.replace(/["\\]/g, '\\$&')}"]`) !== null;
}

/** The hydration implementation installed by `provideClientHydration()`. */
export const clientHydration: ClientHydration = {
  start,
  finish,
  beginView,
  endView,
  claimTemplate,
  setNextPlace,
  claimHostAfter,
  hasServerStyle,
};

/**
 * The reactive dependency graph: nodes, edges, dependency tracking, change
 * propagation and lazy re-validation.
 *
 * Algorithm (push-pull with versions):
 * - Every producer (signal or computed) has a `version` that increases only
 *   when its value actually changes.
 * - Every edge remembers the producer version its consumer last saw.
 * - A signal write pushes DIRTY to direct consumers and CHECK to indirect
 *   ones. Effects reached by the push are queued; nothing recomputes yet.
 * - Consumers pull: a CHECK node walks its sources in order, refreshing
 *   computed sources, and recomputes only if some source version differs from
 *   the one recorded on the edge. Equal results don't bump the version, so
 *   unchanged intermediate values stop propagation (equality cut-off).
 *
 * Liveness: a computed links itself into its sources' subscriber lists only
 * while something observes it (an effect, directly or transitively). An
 * unobserved computed holds edges to its sources but the sources don't point
 * back, so it can be garbage-collected like any other object. Unobserved
 * computeds re-validate by comparing a global write counter instead of
 * relying on push notifications.
 *
 * @internal
 */

/** Node kinds. */
export const SIGNAL_NODE = 0;
export const COMPUTED_NODE = 1;
export const EFFECT_NODE = 2;

/** Node states. Ordered: a higher state is "more stale". */
export const CLEAN = 0;
export const CHECK = 1;
export const DIRTY = 2;

export type EqualFn = (a: unknown, b: unknown) => boolean;

/** A dependency edge between a producer (`source`) and a consumer (`target`). */
export class Edge {
  source: ReactiveNode;
  target: ReactiveNode;
  /** Producer version observed by the consumer when it last read the producer. */
  version: number;
  /** Consumer run in which this edge was last tracked; used for de-duplication. */
  epoch: number;
  prevSource: Edge | null = null;
  nextSource: Edge | null = null;
  prevTarget: Edge | null = null;
  nextTarget: Edge | null = null;

  constructor(source: ReactiveNode, target: ReactiveNode, version: number, epoch: number) {
    this.source = source;
    this.target = target;
    this.version = version;
    this.epoch = epoch;
  }
}

let nextNodeId = 0;

/**
 * One class for all node kinds keeps object shapes monomorphic in the hot
 * paths (`track`, `markTargets`, `needsRecompute`).
 */
export class ReactiveNode {
  readonly kind: number;
  /** Creation order. Effects in one flush run in ascending id order. */
  readonly id: number = nextNodeId++;
  state: number = DIRTY;
  version = 0;
  value: unknown;
  /** For computeds: `value` holds a thrown error that reads must rethrow. */
  hasError = false;
  equal: EqualFn;
  debugName: string | undefined;

  // Producer side: consumers subscribed to this node.
  targets: Edge | null = null;
  targetsTail: Edge | null = null;
  /** The edge most recently tracked for this producer (duplicate-read check). */
  lastEdge: Edge | null = null;

  // Consumer side: producers this node read during its last run.
  sources: Edge | null = null;
  sourcesTail: Edge | null = null;
  /** During a run: the next existing edge that may be reused. */
  cursor: Edge | null = null;
  /** Increments on every run. */
  epoch = 0;
  running = false;
  disposed = false;

  /** Computeds: the derivation function. */
  compute: (() => unknown) | null = null;
  /** Computeds: `globalVersion` at the last validation. */
  lastGlobalVersion = -1;
  /** Effects: re-runs the effect. */
  run: (() => void) | null = null;

  constructor(kind: number, value: unknown, equal: EqualFn, debugName: string | undefined) {
    this.kind = kind;
    this.value = value;
    this.equal = equal;
    this.debugName = debugName;
  }
}

// ---------------------------------------------------------------------------
// Global tracking state
// ---------------------------------------------------------------------------

/** The consumer currently collecting dependencies, or `null` when untracked. */
let activeConsumer: ReactiveNode | null = null;
/** Number of computeds currently evaluating (not reset by `untracked`). */
let computeDepth = 0;
/** Incremented on every signal value change. */
let globalVersion = 0;

/** Effects that became stale and must be (re-)validated by the scheduler. */
export const pendingEffects: ReactiveNode[] = [];

export function getActiveConsumer(): ReactiveNode | null {
  return activeConsumer;
}

export function setActiveConsumer(consumer: ReactiveNode | null): ReactiveNode | null {
  const prev = activeConsumer;
  activeConsumer = consumer;
  return prev;
}

export function isComputing(): boolean {
  return computeDepth > 0;
}

/**
 * Whether a consumer's source edges are linked into its sources' subscriber
 * lists. Effects are always linked, even after being disposed mid-run: their
 * edges are released together when the run ends, so the linked/unlinked state
 * of every edge stays consistent.
 */
function isLive(node: ReactiveNode): boolean {
  return node.kind === EFFECT_NODE || node.targets !== null;
}

// ---------------------------------------------------------------------------
// Edge bookkeeping
// ---------------------------------------------------------------------------

/** Adds `edge` to its source's subscriber list, activating computed sources. */
function linkTarget(edge: Edge): void {
  const source = edge.source;
  const wasObserved = source.targets !== null;
  edge.prevTarget = source.targetsTail;
  edge.nextTarget = null;
  if (source.targetsTail !== null) source.targetsTail.nextTarget = edge;
  else source.targets = edge;
  source.targetsTail = edge;

  if (!wasObserved && source.kind === COMPUTED_NODE) {
    for (let e = source.sources; e !== null; e = e.nextSource) linkTarget(e);
  }
}

/** Removes `edge` from its source's subscriber list, deactivating computed sources. */
function unlinkTarget(edge: Edge): void {
  const source = edge.source;
  if (edge.prevTarget !== null) edge.prevTarget.nextTarget = edge.nextTarget;
  else source.targets = edge.nextTarget;
  if (edge.nextTarget !== null) edge.nextTarget.prevTarget = edge.prevTarget;
  else source.targetsTail = edge.prevTarget;
  edge.prevTarget = edge.nextTarget = null;

  if (source.targets === null && source.kind === COMPUTED_NODE) {
    for (let e = source.sources; e !== null; e = e.nextSource) unlinkTarget(e);
  }
}

/** Records that the active consumer read `source`. */
export function track(source: ReactiveNode): void {
  const consumer = activeConsumer;
  if (consumer === null) return;

  // Fast path: same read order as the previous run, so reuse the edge.
  const cursor = consumer.cursor;
  if (cursor !== null && cursor.source === source) {
    cursor.version = source.version;
    cursor.epoch = consumer.epoch;
    consumer.cursor = cursor.nextSource;
    source.lastEdge = cursor;
    return;
  }

  // Repeated read within the same run.
  const last = source.lastEdge;
  if (last !== null && last.target === consumer && last.epoch === consumer.epoch) {
    last.version = source.version;
    return;
  }

  // New dependency: insert before the cursor so that everything from the
  // cursor onwards is exactly the set of edges not (yet) re-read.
  const edge = new Edge(source, consumer, source.version, consumer.epoch);
  const prev = cursor !== null ? cursor.prevSource : consumer.sourcesTail;
  edge.prevSource = prev;
  edge.nextSource = cursor;
  if (prev !== null) prev.nextSource = edge;
  else consumer.sources = edge;
  if (cursor !== null) cursor.prevSource = edge;
  else consumer.sourcesTail = edge;

  if (isLive(consumer)) linkTarget(edge);
  source.lastEdge = edge;
}

/** Prepares `consumer` to collect dependencies for a new run. */
export function startTracking(consumer: ReactiveNode): ReactiveNode | null {
  consumer.epoch++;
  consumer.cursor = consumer.sources;
  consumer.running = true;
  return setActiveConsumer(consumer);
}

/** Finishes a run: drops dependencies that were not read again. */
export function endTracking(consumer: ReactiveNode, prevConsumer: ReactiveNode | null): void {
  activeConsumer = prevConsumer;
  consumer.running = false;

  if (consumer.disposed) {
    // Disposed during its own run: release every dependency.
    consumer.cursor = consumer.sources;
  }
  const stale = consumer.cursor;
  consumer.cursor = null;
  if (stale === null) return;

  const linked = isLive(consumer);
  const last = stale.prevSource;
  for (let e: Edge | null = stale; e !== null; e = e.nextSource) {
    if (linked) unlinkTarget(e);
    if (e.source.lastEdge === e) e.source.lastEdge = null;
  }
  if (last !== null) last.nextSource = null;
  else consumer.sources = null;
  consumer.sourcesTail = last;
}

/** Releases all dependencies of a consumer that is not currently running. */
export function releaseSources(consumer: ReactiveNode): void {
  const linked = isLive(consumer);
  for (let e = consumer.sources; e !== null; e = e.nextSource) {
    if (linked) unlinkTarget(e);
    if (e.source.lastEdge === e) e.source.lastEdge = null;
  }
  consumer.sources = consumer.sourcesTail = null;
}

// ---------------------------------------------------------------------------
// Propagation (push)
// ---------------------------------------------------------------------------

/** Called after a signal's value changed. */
export function signalChanged(node: ReactiveNode): void {
  node.version++;
  globalVersion++;

  // Direct consumers become DIRTY; everything reachable through computeds
  // becomes CHECK. Iterative to avoid stack overflows on long chains.
  let stack: ReactiveNode[] | null = null;
  for (let e = node.targets; e !== null; e = e.nextTarget) {
    stack = notify(e.target, DIRTY, stack);
  }
  while (stack !== null && stack.length > 0) {
    const computed = stack.pop() as ReactiveNode;
    for (let e = computed.targets; e !== null; e = e.nextTarget) {
      stack = notify(e.target, CHECK, stack);
    }
  }
}

function notify(
  node: ReactiveNode,
  state: number,
  stack: ReactiveNode[] | null,
): ReactiveNode[] | null {
  const prev = node.state;
  if (prev >= state) return stack;
  node.state = state;
  // A node that was already stale has already notified its own consumers.
  if (prev !== CLEAN) return stack;
  if (node.kind === EFFECT_NODE) {
    pendingEffects.push(node);
  } else {
    (stack ??= []).push(node);
  }
  return stack;
}

// ---------------------------------------------------------------------------
// Validation (pull)
// ---------------------------------------------------------------------------

/** Whether any source of `consumer` changed since the consumer last ran. */
export function needsRecompute(consumer: ReactiveNode): boolean {
  for (let e = consumer.sources; e !== null; e = e.nextSource) {
    const source = e.source;
    if (source.kind === COMPUTED_NODE) refreshComputed(source);
    if (source.version !== e.version) return true;
  }
  return false;
}

/** Brings a computed node's cached value up to date. Never throws for user errors. */
export function refreshComputed(node: ReactiveNode): void {
  if (node.targets !== null) {
    // Observed: push notifications keep `state` accurate.
    if (node.state === CLEAN) return;
  } else if (node.lastGlobalVersion === globalVersion && node.state === CLEAN) {
    // Unobserved: nothing anywhere changed since the last validation.
    return;
  }
  if (node.running) {
    throw new Error(
      `LIPI-R004: Cycle detected: computed${node.debugName ? ` '${node.debugName}'` : ''} depends on its own value.`,
    );
  }
  node.lastGlobalVersion = globalVersion;

  if (node.state !== DIRTY && !needsRecompute(node)) {
    node.state = CLEAN;
    return;
  }

  const prevConsumer = startTracking(node);
  computeDepth++;
  let value: unknown;
  let threw = false;
  try {
    value = (node.compute as () => unknown)();
  } catch (error) {
    value = error;
    threw = true;
  } finally {
    computeDepth--;
    endTracking(node, prevConsumer);
  }

  let changed = threw || node.hasError || node.version === 0;
  if (!changed) {
    try {
      changed = !node.equal(node.value, value);
    } catch (error) {
      // A throwing `equal` is an error of this computed, like a throwing computation.
      value = error;
      threw = true;
      changed = true;
    }
  }
  if (changed) {
    node.value = value;
    node.hasError = threw;
    node.version++;
  }
  node.state = CLEAN;
}

/**
 * Extracts one measurement from a Chrome performance trace.
 *
 * - **total**: from the start of the click's `EventDispatch` to the end of
 *   the last `Paint` on the same (renderer main) thread after it, i.e. until
 *   the result is painted.
 * - **script**: the duration of the click's `EventDispatch` (the
 *   synchronous handler work, including any synchronous framework updates).
 *   Work a framework defers to a microtask or animation frame is counted in
 *   `total` but not here.
 */

export interface TraceEvent {
  readonly name: string;
  readonly ph: string;
  readonly ts: number;
  readonly dur?: number;
  readonly pid: number;
  readonly tid: number;
  readonly args?: { readonly data?: { readonly type?: string } };
}

export interface TraceMeasurement {
  /** Milliseconds from click to the end of the final paint. */
  readonly total: number;
  /** Milliseconds spent in the click handler. */
  readonly script: number;
}

export class TraceError extends Error {
  override readonly name = 'TraceError';
}

export function measureClick(events: readonly TraceEvent[]): TraceMeasurement {
  const clicks = events.filter(
    (e) => e.name === 'EventDispatch' && e.ph === 'X' && e.args?.data?.type === 'click',
  );
  if (clicks.length !== 1) {
    throw new TraceError(`Expected exactly one click in the trace, found ${clicks.length}.`);
  }
  const click = clicks[0] as TraceEvent;
  let paintEnd = -1;
  for (const e of events) {
    if (e.name !== 'Paint' || e.ph !== 'X' || e.pid !== click.pid || e.tid !== click.tid) continue;
    if (e.ts < click.ts) continue;
    paintEnd = Math.max(paintEnd, e.ts + (e.dur ?? 0));
  }
  if (paintEnd < 0) throw new TraceError('No paint after the click was recorded.');
  return { total: (paintEnd - click.ts) / 1000, script: (click.dur ?? 0) / 1000 };
}

/** Parses the JSON Chrome writes for a trace (either an object or a bare array). */
export function parseTrace(json: string): TraceEvent[] {
  const parsed = JSON.parse(json) as { traceEvents?: TraceEvent[] } | TraceEvent[];
  return Array.isArray(parsed) ? parsed : (parsed.traceEvents ?? []);
}

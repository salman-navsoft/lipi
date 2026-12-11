/**
 * Small helpers called by compiled templates.
 */
import { sanitizeUrlValue, unwrapSafeValue } from '@lipi-js/core/internal';
import { isSignal, type WritableSignal } from '@lipi-js/reactivity';

/** Interpolation part: `null`/`undefined` → '', everything else stringified. */
export function str(value: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- {{ obj }} uses the object's toString, by design
  return value === null || value === undefined ? '' : String(value);
}

const KEY_ALIASES: Readonly<Record<string, string>> = {
  esc: 'escape',
  space: ' ',
  spacebar: ' ',
  dot: '.',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
  del: 'delete',
};
const SYSTEM_KEYS = ['alt', 'control', 'meta', 'shift'] as const;

/**
 * Key-event modifiers, e.g. `(keydown.enter)` → `['enter']`,
 * `(keydown.control.shift.k)` → `['control', 'shift', 'k']`.
 * System keys must match exactly (no extra ones pressed); the remaining
 * name is compared with `event.key` case-insensitively.
 */
export function keyMatches(event: Event, modifiers: readonly string[]): boolean {
  const e = event as KeyboardEvent;
  if (typeof e.key !== 'string') return false;
  const wanted = new Set(modifiers.map((m) => (m === 'ctrl' ? 'control' : m.toLowerCase())));
  const pressed: Record<(typeof SYSTEM_KEYS)[number], boolean> = {
    alt: e.altKey,
    control: e.ctrlKey,
    meta: e.metaKey,
    shift: e.shiftKey,
  };
  for (const key of SYSTEM_KEYS) {
    if (wanted.has(key) !== pressed[key]) {
      // A system key used as the main key (e.g. `keydown.shift`) is also "pressed".
      if (!(wanted.size === 1 && wanted.has(key) && e.key.toLowerCase() === key)) return false;
    }
    wanted.delete(key);
  }
  if (wanted.size === 0) return true;
  if (wanted.size > 1) return false;
  const [name] = wanted;
  return e.key.toLowerCase() === (KEY_ALIASES[name as string] ?? name);
}

/**
 * Neutralizes script URLs in URL-valued bindings (`[href]`, `[src]`, …):
 * `javascript:` and `vbscript:` URLs, and `data:` URLs other than common
 * images, are prefixed with `unsafe:` so the browser won't run them.
 * Leading whitespace and control characters are ignored when checking, as
 * browsers ignore them too. (Full sanitization arrives in STEP 14.)
 */
export function sanitizeUrl(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  const trusted = unwrapSafeValue(value, 'url');
  if (trusted !== null) return trusted;
  return sanitizeUrlValue(str(value));
}

/** Two-way binding input: a signal target is read, a plain value passed through. */
export function unwrap(value: unknown): unknown {
  return isSignal(value) ? value() : value;
}

/** Two-way binding output: sets a writable signal target, otherwise assigns. */
export function twoWaySet(
  current: unknown,
  assign: (value: unknown) => void,
  value: unknown,
): void {
  if (
    isSignal(current) &&
    typeof (current as Partial<WritableSignal<unknown>>).set === 'function'
  ) {
    (current as WritableSignal<unknown>).set(value);
  } else {
    assign(value);
  }
}

/**
 * Static DOM creation and fine-grained bindings. Every binding is a small
 * effect owned by the active view scope; it writes to the DOM only when the
 * bound value actually changed.
 */
import { batch, effect, untracked } from '@lipi-js/reactivity';
import { addCleanup, getActiveOwner } from '@lipi-js/reactivity/internal';
import { trustedHtml } from '@lipi-js/core/internal';
import { claimTemplate, SERVER_HOOKS } from './hydration.js';

const COMMENT_NODE = 8;

/**
 * Compiles a static HTML string once and returns a factory that clones it.
 * Use `<!>` for block anchors. Single-root templates return that node;
 * otherwise a DocumentFragment.
 *
 * A template whose first node is a comment (an anchor) gets an empty text
 * node in front of it, so a view's first node is never displaced by content
 * that a block inserts before its anchor.
 *
 * `namespace`: the markup is content of an `<svg>` or `<math>` element (a
 * block inside one), so its elements are created in that namespace.
 */
export function template(html: string, namespace?: 'svg' | 'math'): () => Node {
  // Parsed once per document (the server renders with its own documents).
  const parsed = new WeakMap<object, { content: DocumentFragment; single: Node | null }>();
  return () => {
    const doc = document;
    // Server documents share one parsed copy (imported per request).
    const key =
      (doc as unknown as Record<symbol, { cacheKey?: object } | undefined>)[SERVER_HOOKS]
        ?.cacheKey ?? doc;
    let entry = parsed.get(key);
    if (entry === undefined) {
      const tpl = doc.createElement('template');
      // Compiler-generated markup: trusted under Trusted Types (policy `lipi`).
      tpl.innerHTML = trustedHtml(
        namespace === undefined ? html : `<${namespace}>${html}</${namespace}>`,
      );
      const content = tpl.content;
      if (namespace !== undefined) {
        // Unwrap: the elements keep the namespace they were parsed in.
        const wrapper = content.firstChild as Node;
        while (wrapper.firstChild !== null) content.insertBefore(wrapper.firstChild, wrapper);
        content.removeChild(wrapper);
      }
      if (content.firstChild?.nodeType === COMMENT_NODE) {
        content.insertBefore(doc.createTextNode(''), content.firstChild);
      }
      entry = { content, single: content.childNodes.length === 1 ? content.firstChild : null };
      parsed.set(key, entry);
    }
    // Hydration: the server's nodes for this template, when they match.
    return claimTemplate(entry.content) ?? doc.importNode(entry.single ?? entry.content, true);
  };
}

/**
 * Converts a bound value to text the way template interpolation does:
 * `null`/`undefined` become '', everything else uses its string conversion
 * (objects use their own `toString`, as in `{{ obj }}`).
 */
function isTrustedValue(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const tt = (
    globalThis as {
      trustedTypes?: { isHTML(v: unknown): boolean; isScriptURL(v: unknown): boolean };
    }
  ).trustedTypes;
  return tt !== undefined && (tt.isHTML(value) || tt.isScriptURL(value));
}

function toText(value: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- intentional, see above
  return value === null || value === undefined ? '' : String(value);
}

/** Binds a text node's content. `null`/`undefined` render as an empty string. */
export function bindText(node: Text, value: () => unknown): void {
  let previous: string | undefined;
  effect(() => {
    const text = toText(value());
    if (text !== previous) {
      previous = text;
      node.data = text;
    }
  });
}

/** Binds a DOM property (e.g. `value`, `checked`, `disabled`). */
export function bindProperty(element: Element, name: string, value: () => unknown): void {
  let first = true;
  let previous: unknown;
  effect(() => {
    const next = value();
    if (first || !Object.is(next, previous)) {
      first = false;
      previous = next;
      (element as unknown as Record<string, unknown>)[name] = next;
    }
  });
}

/** Binds an attribute. `null`/`undefined` remove it; other values are stringified. */
export function bindAttribute(element: Element, name: string, value: () => unknown): void {
  let previous: string | null | undefined;
  effect(() => {
    const raw = value();
    const next = raw === null || raw === undefined ? null : toText(raw);
    if (next === previous) return;
    previous = next;
    if (next === null) element.removeAttribute(name);
    // Trusted Types values (from the sanitizer instructions) are passed as is.
    else element.setAttribute(name, isTrustedValue(raw) ? (raw as string) : next);
  });
}

/** Toggles one class (`[class.active]="…"`). */
export function bindClass(element: Element, className: string, value: () => unknown): void {
  let previous: boolean | undefined;
  effect(() => {
    const next = Boolean(value());
    if (next === previous) return;
    previous = next;
    element.classList.toggle(className, next);
  });
}

function classSet(value: unknown): Set<string> {
  const result = new Set<string>();
  if (typeof value === 'string') {
    for (const c of value.split(/\s+/)) if (c) result.add(c);
  } else if (Array.isArray(value)) {
    for (const c of value) if (typeof c === 'string' && c) result.add(c);
  } else if (value !== null && typeof value === 'object') {
    for (const [c, on] of Object.entries(value)) if (on) result.add(c);
  }
  return result;
}

/**
 * Binds a set of classes (`[class]="…"`): a string, an array of names or an
 * object of `name: boolean`. Only classes added by this binding are removed;
 * static classes on the element are kept.
 */
export function bindClassMap(element: Element, value: () => unknown): void {
  let previous = new Set<string>();
  effect(() => {
    const next = classSet(value());
    for (const c of previous) if (!next.has(c)) element.classList.remove(c);
    for (const c of next) if (!previous.has(c)) element.classList.add(c);
    previous = next;
  });
}

function cssName(property: string): string {
  return property.startsWith('--')
    ? property
    : property.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function styleValue(raw: unknown, unit: string | undefined): string | null {
  if (raw === null || raw === undefined || raw === false || raw === '') return null;
  return toText(raw) + (unit ?? '');
}

function setStyle(element: Element, property: string, value: string | null): void {
  const style = (element as HTMLElement).style;
  if (value === null) style.removeProperty(property);
  else style.setProperty(property, value);
}

/** Binds one style property (`[style.width.px]="…"`). Empty values remove it. */
export function bindStyle(
  element: Element,
  property: string,
  value: () => unknown,
  unit?: string,
): void {
  const name = cssName(property);
  let previous: string | null | undefined;
  effect(() => {
    const next = styleValue(value(), unit);
    if (next === previous) return;
    previous = next;
    setStyle(element, name, next);
  });
}

function styleEntries(value: unknown): Map<string, string> {
  const result = new Map<string, string>();
  if (typeof value === 'string') {
    for (const decl of value.split(';')) {
      const colon = decl.indexOf(':');
      if (colon === -1) continue;
      const prop = decl.slice(0, colon).trim();
      const v = decl.slice(colon + 1).trim();
      if (prop && v) result.set(cssName(prop), v);
    }
  } else if (value !== null && typeof value === 'object') {
    for (const [prop, raw] of Object.entries(value)) {
      const v = styleValue(raw, undefined);
      if (v !== null) result.set(cssName(prop), v);
    }
  }
  return result;
}

/** Binds several styles (`[style]="…"`): an object or a `a: b; c: d` string. */
export function bindStyleMap(element: Element, value: () => unknown): void {
  let previous = new Map<string, string>();
  effect(() => {
    const next = styleEntries(value());
    for (const prop of previous.keys()) if (!next.has(prop)) setStyle(element, prop, null);
    for (const [prop, v] of next) if (previous.get(prop) !== v) setStyle(element, prop, v);
    previous = next;
  });
}

/**
 * Adds an event listener that is removed when the active view scope is
 * destroyed. The handler runs untracked and inside `batch()`, so several
 * signal writes produce one update (ADR-007). Returns a function that
 * removes the listener early.
 */
export function listen(
  target: EventTarget,
  type: string,
  handler: (event: Event) => unknown,
  options?: AddEventListenerOptions,
): () => void {
  const listener = (event: Event): void => {
    batch(() => untracked(() => handler(event)));
  };
  target.addEventListener(type, listener, options);
  let removed = false;
  const remove = (): void => {
    if (removed) return;
    removed = true;
    target.removeEventListener(type, listener, options);
  };
  const owner = getActiveOwner();
  if (owner !== null) addCleanup(owner, remove);
  return remove;
}

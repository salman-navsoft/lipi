/**
 * The in-page devtools panel: plain DOM in a shadow root (styles don't leak
 * either way), kept current by LIPI effects. Values are written with
 * `textContent` only, so inspected data can't inject markup.
 */
import { effect, signal, untracked, type EffectRef, type Signal } from '@lipi-js/core';
import { Router } from '@lipi-js/router';
import type { ComponentDetails, ComponentRecord } from './index.js';
import { signalFields } from './signals.js';

export interface Panel {
  show(): void;
  hide(): void;
  destroy(): void;
}

interface PanelOptions {
  readonly components: Signal<readonly ComponentRecord[]>;
  readonly parentOf: (record: ComponentRecord) => ComponentRecord | null;
  readonly inspect: (target: object) => ComponentDetails | null;
  readonly close: () => void;
}

const STYLE = `
  :host { all: initial; }
  .panel { position: fixed; right: 12px; bottom: 12px; width: min(720px, calc(100vw - 24px)); height: 360px;
    display: flex; flex-direction: column; background: #fff; color: #1d1d1f; border: 1px solid #ccc;
    border-radius: 8px; box-shadow: 0 6px 24px rgb(0 0 0 / 20%); font: 12px/1.4 system-ui, sans-serif; z-index: 2147483647; }
  header { display: flex; gap: 8px; align-items: center; padding: 6px 10px; border-bottom: 1px solid #e5e5e5; font-weight: 600; }
  header .url { font-weight: 400; color: #666; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  header button { border: 0; background: none; font-size: 16px; cursor: pointer; }
  .body { display: flex; flex: 1; min-height: 0; }
  .tree { margin: 0; padding: 6px 0; list-style: none; width: 40%; overflow: auto; border-right: 1px solid #e5e5e5; }
  .tree li { padding: 2px 10px; cursor: pointer; white-space: nowrap; }
  .tree li[aria-selected="true"] { background: #e8f0fe; }
  .details { flex: 1; overflow: auto; padding: 8px 12px; }
  .details h3 { margin: 10px 0 4px; font-size: 11px; text-transform: uppercase; color: #666; }
  .details dl { margin: 0; display: grid; grid-template-columns: max-content 1fr; gap: 2px 10px; }
  .details dd { margin: 0; font-family: ui-monospace, monospace; word-break: break-all; }
  .empty { color: #888; }
  .highlight { position: fixed; pointer-events: none; outline: 2px solid #4f6bed; background: rgb(79 107 237 / 12%); z-index: 2147483646; }
`;

/** A short, safe text preview of any value. */
export function preview(value: unknown, depth = 0): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string')
    return JSON.stringify(value.length > 80 ? `${value.slice(0, 80)}…` : value);
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint')
    return String(value);
  if (typeof value === 'function') return `ƒ ${value.name || 'anonymous'}()`;
  if (typeof value === 'symbol') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (typeof Element !== 'undefined' && value instanceof Element) return `<${value.localName}>`;
  if (Array.isArray(value)) {
    if (depth > 0) return `Array(${String(value.length)})`;
    const items = value.slice(0, 5).map((v) => preview(v, depth + 1));
    return `[${items.join(', ')}${value.length > 5 ? `, …${String(value.length - 5)} more` : ''}]`;
  }
  if (depth > 0) return '{…}';
  const entries = Object.entries(value)
    .slice(0, 5)
    .map(([k, v]) => `${k}: ${preview(v, depth + 1)}`);
  const name = value.constructor.name;
  const prefix = name && name !== 'Object' ? `${name} ` : '';
  return `${prefix}{${entries.join(', ')}${Object.keys(value).length > 5 ? ', …' : ''}}`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { className?: string; text?: string } = {},
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  return node;
}

export function createPanel(options: PanelOptions): Panel {
  const host = el('div');
  host.setAttribute('data-lipi-devtools', '');
  const root = host.attachShadow({ mode: 'open' });
  const style = el('style', { text: STYLE });
  const panel = el('div', { className: 'panel' });
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'LIPI devtools');
  const header = el('header');
  const url = el('span', { className: 'url' });
  const closeButton = el('button', { text: '×' });
  closeButton.setAttribute('aria-label', 'Close devtools');
  closeButton.addEventListener('click', options.close);
  header.append(el('span', { text: 'LIPI devtools' }), url, closeButton);
  const tree = el('ul', { className: 'tree' });
  tree.setAttribute('role', 'tree');
  tree.setAttribute('aria-label', 'Components');
  const details = el('section', { className: 'details' });
  details.setAttribute('aria-label', 'Component details');
  const body = el('div', { className: 'body' });
  body.append(tree, details);
  panel.append(header, body);
  const highlight = el('div', { className: 'highlight' });
  highlight.hidden = true;
  root.append(style, panel, highlight);

  const selected = signal<ComponentRecord | null>(null);
  const effects: EffectRef[] = [];

  // Component tree: indentation follows DOM nesting.
  effects.push(
    effect(() => {
      const list = options.components();
      const current = selected();
      untracked(() => {
        if (current !== null && !list.includes(current)) selected.set(null);
        tree.textContent = '';
        const depth = (r: ComponentRecord): number => {
          let d = 0;
          for (let p = options.parentOf(r); p !== null; p = options.parentOf(p)) d++;
          return d;
        };
        const ordered = [...list].sort((a, b) =>
          a.host === b.host
            ? 0
            : a.host.compareDocumentPosition(b.host) & Node.DOCUMENT_POSITION_FOLLOWING
              ? -1
              : 1,
        );
        for (const record of ordered) {
          const item = el('li', { text: `<${record.host.localName}> ${record.name}` });
          item.setAttribute('role', 'treeitem');
          item.setAttribute('aria-selected', String(record === current));
          item.style.paddingLeft = `${String(10 + depth(record) * 14)}px`;
          item.addEventListener('click', () => {
            selected.set(record);
          });
          item.addEventListener('mouseenter', () => {
            const rect = record.host.getBoundingClientRect();
            Object.assign(highlight.style, {
              left: `${String(rect.left)}px`,
              top: `${String(rect.top)}px`,
              width: `${String(rect.width)}px`,
              height: `${String(rect.height)}px`,
            });
            highlight.hidden = false;
          });
          item.addEventListener('mouseleave', () => {
            highlight.hidden = true;
          });
          tree.append(item);
        }
        if (list.length === 0)
          tree.append(el('li', { className: 'empty', text: 'No components yet.' }));
      });
    }),
  );

  // Details of the selected component; signal values stay live.
  effects.push(
    effect(() => {
      const record = selected();
      if (record === null) {
        untracked(() => {
          details.textContent = '';
          details.append(el('p', { className: 'empty', text: 'Select a component.' }));
        });
        return;
      }
      // Read every signal field (tracked), so the details follow their values.
      for (const [, read] of signalFields(record.instance)) read();
      const info = untracked(() => options.inspect(record.instance));
      untracked(() => {
        details.textContent = '';
        if (info === null) return;
        details.append(
          el('strong', { text: info.name }),
          el('div', { text: info.selector ?? '(no selector)' }),
        );
        const section = (title: string, rows: [string, string][]): void => {
          details.append(el('h3', { text: title }));
          if (rows.length === 0) {
            details.append(el('div', { className: 'empty', text: 'none' }));
            return;
          }
          const dl = el('dl');
          for (const [k, v] of rows) dl.append(el('dt', { text: k }), el('dd', { text: v }));
          details.append(dl);
        };
        section(
          'Inputs',
          info.inputs.map((name) => [name, '']),
        );
        section(
          'Signals',
          Object.entries(info.signals).map(([k, v]) => [k, preview(v)]),
        );
        section(
          'Outputs',
          info.outputs.map((name) => [name, '']),
        );
        section(
          'Providers',
          info.providers.map((name) => [name, '']),
        );
        if (info.parent !== null) section('Parent', [[info.parent, '']]);
      });
    }),
  );

  // The router URL, when the app has a router (found once, from a live component).
  let router: Router | null = null;
  effects.push(
    effect(() => {
      const list = options.components();
      if (list.length === 0) router = null; // the app is gone
      if (router === null) {
        const live = list.find((c) => !c.injector.destroyed);
        router = live ? untracked(() => live.injector.get(Router, { optional: true })) : null;
      }
      const current = router?.url() ?? '';
      untracked(() => {
        url.textContent = current === '' ? '' : `Route: ${current}`;
      });
    }),
  );

  return {
    show: () => {
      if (!host.isConnected) document.body.append(host);
      host.hidden = false;
    },
    hide: () => {
      host.hidden = true;
      highlight.hidden = true;
    },
    destroy: () => {
      for (const e of effects) e.destroy();
      host.remove();
    },
  };
}

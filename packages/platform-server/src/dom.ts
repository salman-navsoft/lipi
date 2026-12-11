/**
 * A small DOM for server rendering: enough for LIPI's runtime (templates,
 * text, comments, attributes, classes, styles, properties that have an
 * attribute form) and HTML serialization. It is not a browser: no layout,
 * no events, no scripts.
 */

export const ELEMENT_NODE = 1;
export const TEXT_NODE = 3;
export const COMMENT_NODE = 8;
export const DOCUMENT_NODE = 9;
export const DOCUMENT_TYPE_NODE = 10;
export const DOCUMENT_FRAGMENT_NODE = 11;

/** Elements without end tags. */
export const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);
/** Elements whose content is raw text (not parsed, not escaped). */
const RAW_TEXT = new Set(['script', 'style']);
/** Elements whose content is text with entities but no tags. */
const ESCAPABLE_RAW_TEXT = new Set(['textarea', 'title']);

/**
 * Base class of the server DOM's nodes: tree structure, text content and cloning.
 * Event methods are accepted and do nothing, since the server has no events.
 */
export class ServerNode {
  readonly nodeType: number;
  ownerDocument: ServerDocument | null;
  parentNode: ServerNode | null = null;
  readonly childNodes: ServerNode[] = [];

  constructor(nodeType: number, ownerDocument: ServerDocument | null) {
    this.nodeType = nodeType;
    this.ownerDocument = ownerDocument;
  }

  get nodeName(): string {
    return '#node';
  }
  get parentElement(): ServerElement | null {
    return this.parentNode instanceof ServerElement ? this.parentNode : null;
  }
  get firstChild(): ServerNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): ServerNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling(): ServerNode | null {
    const siblings = this.parentNode?.childNodes;
    return siblings ? (siblings[siblings.indexOf(this) + 1] ?? null) : null;
  }
  get previousSibling(): ServerNode | null {
    const siblings = this.parentNode?.childNodes;
    if (!siblings) return null;
    const i = siblings.indexOf(this);
    return i > 0 ? (siblings[i - 1] ?? null) : null;
  }
  get isConnected(): boolean {
    let top = this.parentNode;
    if (top === null) return this.nodeType === DOCUMENT_NODE;
    while (top.parentNode !== null) top = top.parentNode;
    return top.nodeType === DOCUMENT_NODE;
  }

  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(value: string | null) {
    for (const c of [...this.childNodes]) this.removeChild(c);
    if (value !== null && value !== '') this.appendChild(this.doc().createTextNode(value));
  }

  hasChildNodes(): boolean {
    return this.childNodes.length > 0;
  }

  contains(other: ServerNode | null): boolean {
    for (let n = other; n !== null; n = n.parentNode) if (n === this) return true;
    return false;
  }

  appendChild<T extends ServerNode>(node: T): T {
    return this.insertBefore(node, null);
  }

  insertBefore<T extends ServerNode>(node: T, ref: ServerNode | null): T {
    if (ref !== null && ref.parentNode !== this) {
      throw new Error('LIPI-S001: insertBefore: the reference node is not a child of this node.');
    }
    if (node.contains(this)) throw new Error('LIPI-S001: Cannot insert a node into itself.');
    const nodes = node.nodeType === DOCUMENT_FRAGMENT_NODE ? [...node.childNodes] : [node];
    for (const n of nodes) n.parentNode?.removeChild(n);
    const index = ref === null ? this.childNodes.length : this.childNodes.indexOf(ref);
    this.childNodes.splice(index, 0, ...nodes);
    for (const n of nodes) {
      n.parentNode = this;
      n.adopt(this.ownerDocument ?? (this as unknown as ServerDocument));
    }
    return node;
  }

  removeChild<T extends ServerNode>(node: T): T {
    const i = this.childNodes.indexOf(node);
    if (i === -1) throw new Error('LIPI-S001: removeChild: not a child of this node.');
    this.childNodes.splice(i, 1);
    node.parentNode = null;
    return node;
  }

  replaceChild<T extends ServerNode>(node: ServerNode, old: T): T {
    this.insertBefore(node, old);
    return this.removeChild(old);
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  before(...nodes: (ServerNode | string)[]): void {
    const parent = this.parentNode;
    if (parent === null) return;
    for (const n of nodes) parent.insertBefore(this.toNode(n), this);
  }

  after(...nodes: (ServerNode | string)[]): void {
    const parent = this.parentNode;
    if (parent === null) return;
    let ref = this.nextSibling;
    for (const n of nodes) {
      const node = this.toNode(n);
      parent.insertBefore(node, ref);
      ref = node.nextSibling;
    }
  }

  append(...nodes: (ServerNode | string)[]): void {
    for (const n of nodes) this.appendChild(this.toNode(n));
  }

  cloneNode(deep = false): ServerNode {
    const copy = this.shallowClone(this.doc());
    if (deep) for (const c of this.childNodes) copy.appendChild(c.cloneNode(true));
    return copy;
  }

  /** @internal */
  shallowClone(doc: ServerDocument): ServerNode {
    return new ServerNode(this.nodeType, doc);
  }

  /** @internal */
  adopt(doc: ServerDocument): void {
    if (this.ownerDocument === doc || this.nodeType === DOCUMENT_NODE) return;
    this.ownerDocument = doc;
    for (const c of this.childNodes) c.adopt(doc);
  }

  /** No events on the server: listeners are accepted and ignored. */
  addEventListener(): void {
    // Server rendering has no user interaction.
  }
  removeEventListener(): void {
    // See addEventListener.
  }
  dispatchEvent(): boolean {
    return true;
  }

  protected doc(): ServerDocument {
    const d =
      this.nodeType === DOCUMENT_NODE ? (this as unknown as ServerDocument) : this.ownerDocument;
    if (d === null)
      throw new Error(
        'LIPI-S002: Node has no owner document. This is probably a bug in LIPI; please report it.',
      );
    return d;
  }

  private toNode(n: ServerNode | string): ServerNode {
    return typeof n === 'string' ? this.doc().createTextNode(n) : n;
  }
}

export class ServerCharacterData extends ServerNode {
  data: string;
  constructor(nodeType: number, doc: ServerDocument | null, data: string) {
    super(nodeType, doc);
    this.data = data;
  }
  get nodeValue(): string {
    return this.data;
  }
  set nodeValue(value: string | null) {
    this.data = value ?? '';
  }
  override get textContent(): string {
    return this.nodeType === TEXT_NODE ? this.data : '';
  }
  override set textContent(value: string | null) {
    this.data = value ?? '';
  }
  get length(): number {
    return this.data.length;
  }
  override shallowClone(doc: ServerDocument): ServerNode {
    return new ServerCharacterData(this.nodeType, doc, this.data);
  }
}

export class ServerText extends ServerCharacterData {
  constructor(doc: ServerDocument | null, data: string) {
    super(TEXT_NODE, doc, data);
  }
  override get nodeName(): string {
    return '#text';
  }
  override shallowClone(doc: ServerDocument): ServerNode {
    return new ServerText(doc, this.data);
  }
}

export class ServerComment extends ServerCharacterData {
  constructor(doc: ServerDocument | null, data: string) {
    super(COMMENT_NODE, doc, data);
  }
  override get nodeName(): string {
    return '#comment';
  }
  override shallowClone(doc: ServerDocument): ServerNode {
    return new ServerComment(doc, this.data);
  }
}

export class ServerFragment extends ServerNode {
  constructor(doc: ServerDocument | null) {
    super(DOCUMENT_FRAGMENT_NODE, doc);
  }
  override get nodeName(): string {
    return '#document-fragment';
  }
  override shallowClone(doc: ServerDocument): ServerNode {
    return new ServerFragment(doc);
  }
  querySelector(selector: string): ServerElement | null {
    return querySelectorIn(this, selector);
  }
}

/** An open shadow root, serialized as declarative shadow DOM. */
export class ServerShadowRoot extends ServerFragment {
  readonly host: ServerElement;
  readonly mode = 'open';
  constructor(host: ServerElement) {
    super(host.ownerDocument);
    this.host = host;
  }
}

class ClassList {
  private readonly el: ServerElement;
  constructor(el: ServerElement) {
    this.el = el;
  }
  private get list(): string[] {
    return (this.el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
  }
  private set list(values: string[]) {
    if (values.length === 0) this.el.removeAttribute('class');
    else this.el.setAttribute('class', values.join(' '));
  }
  get length(): number {
    return this.list.length;
  }
  contains(name: string): boolean {
    return this.list.includes(name);
  }
  add(...names: string[]): void {
    const list = this.list;
    for (const n of names) if (!list.includes(n)) list.push(n);
    this.list = list;
  }
  remove(...names: string[]): void {
    this.list = this.list.filter((c) => !names.includes(c));
  }
  toggle(name: string, force?: boolean): boolean {
    const on = force ?? !this.contains(name);
    if (on) this.add(name);
    else this.remove(name);
    return on;
  }
  [Symbol.iterator](): IterableIterator<string> {
    return this.list[Symbol.iterator]();
  }
  toString(): string {
    return this.list.join(' ');
  }
}

/** `element.style`: properties kept in order, serialized to the `style` attribute. */
class StyleDeclaration {
  private readonly el: ServerElement;
  constructor(el: ServerElement) {
    this.el = el;
  }
  private read(): Map<string, string> {
    const map = new Map<string, string>();
    for (const part of (this.el.getAttribute('style') ?? '').split(';')) {
      const i = part.indexOf(':');
      if (i === -1) continue;
      const name = part.slice(0, i).trim();
      if (name) map.set(name, part.slice(i + 1).trim());
    }
    return map;
  }
  private write(map: Map<string, string>): void {
    const css = [...map].map(([k, v]) => `${k}: ${v};`).join(' ');
    if (css === '') this.el.removeAttribute('style');
    else this.el.setAttribute('style', css);
  }
  get cssText(): string {
    return this.el.getAttribute('style') ?? '';
  }
  set cssText(value: string) {
    if (value) this.el.setAttribute('style', value);
    else this.el.removeAttribute('style');
  }
  getPropertyValue(name: string): string {
    return this.read().get(name) ?? '';
  }
  setProperty(name: string, value: string | null, priority?: string): void {
    const map = this.read();
    if (value === null || value === '') map.delete(name);
    else map.set(name, priority === 'important' ? `${value} !important` : value);
    this.write(map);
  }
  removeProperty(name: string): string {
    const map = this.read();
    const old = map.get(name) ?? '';
    map.delete(name);
    this.write(map);
    return old;
  }
}

const kebabCase = (prop: string): string =>
  prop.startsWith('--') ? prop : prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** `style.color = 'red'` style access, on top of StyleDeclaration. */
function styleProxy(decl: StyleDeclaration): StyleDeclaration {
  return new Proxy(decl, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && !(prop in target))
        return target.getPropertyValue(kebabCase(prop));
      const value: unknown = Reflect.get(target, prop, receiver);
      return typeof value === 'function'
        ? (value as (...a: unknown[]) => unknown).bind(target)
        : value;
    },
    set(target, prop, value) {
      if (typeof prop === 'string' && !(prop in target)) {
        target.setProperty(kebabCase(prop), value === null ? null : (value as string));
        return true;
      }
      return Reflect.set(target, prop, value);
    },
  });
}

/** Boolean properties reflected as attributes. */
const BOOLEAN_PROPS: Record<string, string> = {
  disabled: 'disabled',
  hidden: 'hidden',
  required: 'required',
  readOnly: 'readonly',
  multiple: 'multiple',
  autofocus: 'autofocus',
  open: 'open',
  defaultChecked: 'checked',
  defaultSelected: 'selected',
};
/** String properties reflected as attributes. */
const STRING_PROPS: Record<string, string> = {
  id: 'id',
  className: 'class',
  title: 'title',
  lang: 'lang',
  dir: 'dir',
  href: 'href',
  src: 'src',
  alt: 'alt',
  type: 'type',
  name: 'name',
  placeholder: 'placeholder',
  htmlFor: 'for',
  target: 'target',
  rel: 'rel',
  role: 'role',
  action: 'action',
  method: 'method',
  min: 'min',
  max: 'max',
  step: 'step',
  pattern: 'pattern',
  autocomplete: 'autocomplete',
  tabIndex: 'tabindex',
};

/** An element of the server DOM, with attributes, `classList`, `style` and selector queries. */
export class ServerElement extends ServerNode {
  /** Lower-case element name. */
  readonly localName: string;
  readonly namespaceURI: string | null = 'http://www.w3.org/1999/xhtml';
  /** Attributes in insertion order (lower-case names). */
  readonly attributeMap = new Map<string, string>();
  shadowRoot: ServerShadowRoot | null = null;
  private classListView: ClassList | null = null;
  private styleView: StyleDeclaration | null = null;
  /** `<template>` content. */
  private contentFragment: ServerFragment | null = null;

  constructor(doc: ServerDocument | null, localName: string) {
    super(ELEMENT_NODE, doc);
    this.localName = localName.toLowerCase();
  }

  override get nodeName(): string {
    return this.tagName;
  }
  get tagName(): string {
    return this.localName.toUpperCase();
  }

  get attributes(): { name: string; value: string }[] {
    return [...this.attributeMap].map(([name, value]) => ({ name, value }));
  }
  getAttribute(name: string): string | null {
    return this.attributeMap.get(name.toLowerCase()) ?? null;
  }
  hasAttribute(name: string): boolean {
    return this.attributeMap.has(name.toLowerCase());
  }
  setAttribute(name: string, value: unknown): void {
    this.attributeMap.set(
      name.toLowerCase(),
      typeof value === 'string' ? value : `${value as number}`,
    );
  }
  removeAttribute(name: string): void {
    this.attributeMap.delete(name.toLowerCase());
  }
  toggleAttribute(name: string, force?: boolean): boolean {
    const on = force ?? !this.hasAttribute(name);
    if (on) this.setAttribute(name, '');
    else this.removeAttribute(name);
    return on;
  }
  getAttributeNames(): string[] {
    return [...this.attributeMap.keys()];
  }

  get classList(): ClassList {
    return (this.classListView ??= new ClassList(this));
  }
  get style(): StyleDeclaration {
    return (this.styleView ??= styleProxy(new StyleDeclaration(this)));
  }

  get children(): ServerElement[] {
    return this.childNodes.filter((c): c is ServerElement => c instanceof ServerElement);
  }
  get firstElementChild(): ServerElement | null {
    return this.children[0] ?? null;
  }
  get nextElementSibling(): ServerElement | null {
    for (let n = this.nextSibling; n !== null; n = n.nextSibling)
      if (n instanceof ServerElement) return n;
    return null;
  }

  /** `<template>` content. */
  get content(): ServerFragment {
    return (this.contentFragment ??= new ServerFragment(this.ownerDocument));
  }

  get innerHTML(): string {
    const target = this.localName === 'template' ? this.content : this;
    return target.childNodes.map((c) => serializeNode(c, {})).join('');
  }
  set innerHTML(html: string) {
    const target = this.localName === 'template' ? this.content : this;
    for (const c of [...target.childNodes]) target.removeChild(c);
    for (const n of parseFragment(html, this.doc(), this.localName)) target.appendChild(n);
  }
  get outerHTML(): string {
    return serializeNode(this, {});
  }

  attachShadow(_init: { mode: string }): ServerShadowRoot {
    if (this.shadowRoot !== null)
      throw new Error('LIPI-S003: This element already has a shadow root.');
    this.shadowRoot = new ServerShadowRoot(this);
    return this.shadowRoot;
  }

  // -- Form state (reflected so it is rendered) --------------------------------

  get value(): string {
    if (this.localName === 'textarea') return this.textContent;
    if (this.localName === 'select') return this.selectedOptions[0]?.value ?? '';
    if (this.localName === 'option') return this.getAttribute('value') ?? this.textContent;
    return this.getAttribute('value') ?? '';
  }
  set value(v: string) {
    const value = v;
    if (this.localName === 'textarea') this.textContent = value;
    else if (this.localName === 'select') {
      for (const o of this.options) o.selected = o.value === value;
    } else this.setAttribute('value', value);
  }
  get checked(): boolean {
    return this.hasAttribute('checked');
  }
  set checked(on: boolean) {
    this.toggleAttribute('checked', on);
  }
  get selected(): boolean {
    return this.hasAttribute('selected');
  }
  set selected(on: boolean) {
    if (on && this.localName === 'option') {
      const select = this.closestSelect();
      if (select !== null && !select.hasAttribute('multiple'))
        for (const o of select.options) if (o !== this) o.removeAttribute('selected');
    }
    this.toggleAttribute('selected', on);
  }
  get options(): ServerElement[] {
    const out: ServerElement[] = [];
    const walk = (n: ServerNode): void => {
      for (const c of n.childNodes) {
        if (c instanceof ServerElement) {
          if (c.localName === 'option') out.push(c);
          else walk(c);
        }
      }
    };
    walk(this);
    return out;
  }
  get selectedOptions(): ServerElement[] {
    return this.options.filter((o) => o.selected);
  }
  get selectedIndex(): number {
    return this.options.findIndex((o) => o.selected);
  }
  set selectedIndex(i: number) {
    this.options.forEach((o, j) => {
      o.toggleAttribute('selected', i === j);
    });
  }
  get text(): string {
    return this.textContent;
  }
  get index(): number {
    return this.closestSelect()?.options.indexOf(this) ?? 0;
  }
  private closestSelect(): ServerElement | null {
    for (let p = this.parentElement; p !== null; p = p.parentElement)
      if (p.localName === 'select') return p;
    return null;
  }

  querySelector(selector: string): ServerElement | null {
    return querySelectorIn(this, selector);
  }
  querySelectorAll(selector: string): ServerElement[] {
    return querySelectorAllIn(this, selector);
  }
  matches(selector: string): boolean {
    return matchesSimple(this, selector);
  }

  override shallowClone(doc: ServerDocument): ServerNode {
    const copy = new ServerElement(doc, this.localName);
    for (const [k, v] of this.attributeMap) copy.attributeMap.set(k, v);
    if (this.contentFragment !== null) {
      for (const c of this.contentFragment.childNodes) copy.content.appendChild(c.cloneNode(true));
    }
    return copy;
  }
}

// Reflected properties.
for (const [prop, attr] of Object.entries(BOOLEAN_PROPS)) {
  Object.defineProperty(ServerElement.prototype, prop, {
    get(this: ServerElement) {
      return this.hasAttribute(attr);
    },
    set(this: ServerElement, on: unknown) {
      this.toggleAttribute(attr, Boolean(on));
    },
    configurable: true,
  });
}
for (const [prop, attr] of Object.entries(STRING_PROPS)) {
  Object.defineProperty(ServerElement.prototype, prop, {
    get(this: ServerElement) {
      return this.getAttribute(attr) ?? '';
    },
    set(this: ServerElement, value: unknown) {
      if (value === null || value === undefined) this.removeAttribute(attr);
      else this.setAttribute(attr, value);
    },
    configurable: true,
  });
}

export class ServerDocumentType extends ServerNode {
  readonly name: string;
  constructor(doc: ServerDocument | null, name: string) {
    super(DOCUMENT_TYPE_NODE, doc);
    this.name = name;
  }
  override shallowClone(doc: ServerDocument): ServerNode {
    return new ServerDocumentType(doc, this.name);
  }
}

/** A document of the server DOM; `head` and `body` are created on first access if missing. */
export class ServerDocument extends ServerNode {
  constructor() {
    super(DOCUMENT_NODE, null);
  }
  override get nodeName(): string {
    return '#document';
  }
  get documentElement(): ServerElement | null {
    return this.childNodes.find((c): c is ServerElement => c instanceof ServerElement) ?? null;
  }
  get head(): ServerElement {
    return this.ensure('head');
  }
  get body(): ServerElement {
    return this.ensure('body');
  }
  get defaultView(): null {
    return null;
  }
  createElement(name: string): ServerElement {
    return new ServerElement(this, name);
  }
  createElementNS(_ns: string | null, name: string): ServerElement {
    return new ServerElement(this, name);
  }
  createTextNode(data: string): ServerText {
    return new ServerText(this, data);
  }
  createComment(data: string): ServerComment {
    return new ServerComment(this, data);
  }
  createDocumentFragment(): ServerFragment {
    return new ServerFragment(this);
  }
  /** Deep-copies a node (from any document, including a browser's) into this document. */
  importNode(node: unknown, deep = false): ServerNode {
    return importForeign(node, this, deep);
  }
  getElementById(id: string): ServerElement | null {
    return querySelectorIn(this, `#${id}`);
  }
  querySelector(selector: string): ServerElement | null {
    return querySelectorIn(this, selector);
  }
  querySelectorAll(selector: string): ServerElement[] {
    return querySelectorAllIn(this, selector);
  }
  /** Creates html, head and body if missing. */
  ensureStructure(): void {
    this.ensure('head');
    this.ensure('body');
  }
  private ensure(name: 'head' | 'body'): ServerElement {
    const html = this.documentElement ?? this.appendChild(this.createElement('html'));
    const existing = html.children.find((c) => c.localName === name);
    if (existing) return existing;
    const el = this.createElement(name);
    if (name === 'head') html.insertBefore(el, html.firstChild);
    else html.appendChild(el);
    return el;
  }
}

/** Copies a DOM-like node (server or browser) into `doc`. */
function importForeign(node: unknown, doc: ServerDocument, deep: boolean): ServerNode {
  if (node instanceof ServerNode && node.ownerDocument === doc && !deep)
    return node.cloneNode(false);
  const n = node as {
    nodeType: number;
    data?: string;
    localName?: string;
    attributes?: ArrayLike<{ name: string; value: string }>;
    childNodes: ArrayLike<unknown>;
    content?: { childNodes: ArrayLike<unknown> };
  };
  let copy: ServerNode;
  switch (n.nodeType) {
    case TEXT_NODE:
      return new ServerText(doc, n.data ?? '');
    case COMMENT_NODE:
      return new ServerComment(doc, n.data ?? '');
    case DOCUMENT_FRAGMENT_NODE:
      copy = new ServerFragment(doc);
      break;
    case ELEMENT_NODE: {
      const el = new ServerElement(doc, n.localName ?? 'div');
      for (const a of Array.from(n.attributes ?? [])) el.attributeMap.set(a.name, a.value);
      if (deep && el.localName === 'template' && n.content) {
        for (const c of Array.from(n.content.childNodes))
          el.content.appendChild(importForeign(c, doc, true));
      }
      copy = el;
      break;
    }
    default:
      throw new Error(`LIPI-S004: Cannot import a node of type ${String(n.nodeType)}.`);
  }
  if (deep) for (const c of Array.from(n.childNodes)) copy.appendChild(importForeign(c, doc, true));
  return copy;
}

// ---------------------------------------------------------------------------
// Selectors (simple compound selectors only: tag#id.class[attr][attr=value])
// ---------------------------------------------------------------------------

function matchesSimple(el: ServerElement, selector: string): boolean {
  return selector.split(',').some((part) => matchesCompound(el, part.trim()));
}

interface Condition {
  readonly tag?: string;
  readonly id?: string;
  readonly cls?: string;
  readonly attr?: string;
  readonly value?: string;
}

const parsedSelectors = new Map<string, readonly Condition[]>();

/** Parses a compound selector (tag#id.class[attr][attr=value]); throws LIPI-S005 otherwise. */
function parseCompound(selector: string): readonly Condition[] {
  const cached = parsedSelectors.get(selector);
  if (cached) return cached;
  const re = /([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w:-]+)(?:=["']?([^"'\]]*)["']?)?\]|\*/y;
  const conditions: Condition[] = [];
  let pos = 0;
  while (pos < selector.length) {
    re.lastIndex = pos;
    const m = re.exec(selector);
    if (m === null) {
      throw new Error(
        `LIPI-S005: The server DOM supports simple selectors only, not '${selector}'.`,
      );
    }
    pos = re.lastIndex;
    const [, tag, id, cls, attr, value] = m;
    conditions.push({
      ...(tag !== undefined ? { tag: tag.toLowerCase() } : {}),
      ...(id !== undefined ? { id } : {}),
      ...(cls !== undefined ? { cls } : {}),
      ...(attr !== undefined ? { attr } : {}),
      ...(value !== undefined ? { value } : {}),
    });
  }
  if (selector === '') throw new Error(`LIPI-S005: Empty selector.`);
  parsedSelectors.set(selector, conditions);
  return conditions;
}

function matchesCompound(el: ServerElement, selector: string): boolean {
  return parseCompound(selector).every(
    (c) =>
      (c.tag === undefined || el.localName === c.tag) &&
      (c.id === undefined || el.getAttribute('id') === c.id) &&
      (c.cls === undefined || el.classList.contains(c.cls)) &&
      (c.attr === undefined ||
        (el.getAttribute(c.attr) !== null &&
          (c.value === undefined || el.getAttribute(c.attr) === c.value))),
  );
}

function* elementsIn(root: ServerNode): Generator<ServerElement> {
  for (const c of root.childNodes) {
    if (c instanceof ServerElement) {
      yield c;
      yield* elementsIn(c);
    }
  }
}

/** Throws LIPI-S005 for selectors the server DOM can't evaluate. */
function checkSelector(selector: string): void {
  for (const part of selector.split(',')) parseCompound(part.trim());
}

function querySelectorIn(root: ServerNode, selector: string): ServerElement | null {
  checkSelector(selector);
  for (const el of elementsIn(root)) if (matchesSimple(el, selector)) return el;
  return null;
}

function querySelectorAllIn(root: ServerNode, selector: string): ServerElement[] {
  checkSelector(selector);
  return [...elementsIn(root)].filter((el) => matchesSimple(el, selector));
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  times: '×',
  middot: '·',
  laquo: '«',
  raquo: '»',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X'))
      return String.fromCodePoint(parseInt(body.slice(2), 16));
    if (body.startsWith('#')) return String.fromCodePoint(parseInt(body.slice(1), 10));
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/**
 * Parses well-formed HTML (as produced by the LIPI compiler, or simple
 * `innerHTML` and page shells). It doesn't apply the browser's error
 * recovery rules (implied end tags, table fixups).
 */
export function parseFragment(html: string, doc: ServerDocument, context = 'div'): ServerNode[] {
  const templateOwners = new WeakMap<ServerNode, ServerElement>();
  const root = new ServerFragment(doc);
  const stack: ServerNode[] = [root];
  const top = (): ServerNode => stack[stack.length - 1] as ServerNode;
  let i = 0;
  if (RAW_TEXT.has(context) || ESCAPABLE_RAW_TEXT.has(context)) {
    root.appendChild(
      doc.createTextNode(ESCAPABLE_RAW_TEXT.has(context) ? decodeEntities(html) : html),
    );
    return [...root.childNodes];
  }
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1 || lt > i) {
      const end = lt === -1 ? html.length : lt;
      top().appendChild(doc.createTextNode(decodeEntities(html.slice(i, end))));
      i = end;
      continue;
    }
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      const close = end === -1 ? html.length : end;
      top().appendChild(doc.createComment(html.slice(i + 4, close)));
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith('<!', i) || html.startsWith('<?', i)) {
      // `<!>` (empty comment), `<!doctype html>`, bogus comments.
      const end = html.indexOf('>', i);
      const body = html.slice(i + 2, end === -1 ? html.length : end);
      if (/^doctype/i.test(body)) {
        top().appendChild(
          new ServerDocumentType(doc, body.replace(/^doctype\s*/i, '').trim() || 'html'),
        );
      } else {
        top().appendChild(doc.createComment(body));
      }
      i = end === -1 ? html.length : end + 1;
      continue;
    }
    if (html.startsWith('</', i)) {
      const end = html.indexOf('>', i);
      const name = html
        .slice(i + 2, end === -1 ? html.length : end)
        .trim()
        .toLowerCase();
      // Pop to the matching open element (ignore stray end tags).
      for (let s = stack.length - 1; s > 0; s--) {
        const node = stack[s];
        const element =
          node instanceof ServerElement ? node : templateOwners.get(node as ServerNode);
        if (element !== undefined && element.localName === name) {
          stack.length = s;
          break;
        }
      }
      i = end === -1 ? html.length : end + 1;
      continue;
    }
    // Start tag.
    const tagMatch = /^<([a-zA-Z][\w:.-]*)/.exec(html.slice(i));
    if (tagMatch === null) {
      top().appendChild(doc.createTextNode('<'));
      i++;
      continue;
    }
    const name = (tagMatch[1] as string).toLowerCase();
    const el = doc.createElement(name);
    i += tagMatch[0].length;
    const attrRe = /\s*([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?|\s*(\/?)>/y;
    let selfClosing = false;
    for (;;) {
      attrRe.lastIndex = i;
      const a = attrRe.exec(html);
      if (a === null) {
        i = html.length;
        break;
      }
      i = attrRe.lastIndex;
      if (a[0].trimStart().endsWith('>') && a[1] === undefined) {
        selfClosing = a[5] === '/';
        break;
      }
      const attrName = (a[1] as string).toLowerCase();
      if (!el.hasAttribute(attrName))
        el.setAttribute(attrName, decodeEntities(a[2] ?? a[3] ?? a[4] ?? ''));
    }
    top().appendChild(el);
    if (VOID_ELEMENTS.has(name) || selfClosing) continue;
    if (RAW_TEXT.has(name) || ESCAPABLE_RAW_TEXT.has(name)) {
      const close = html.toLowerCase().indexOf(`</${name}`, i);
      const end = close === -1 ? html.length : close;
      const text = html.slice(i, end);
      if (text !== '')
        el.appendChild(
          doc.createTextNode(ESCAPABLE_RAW_TEXT.has(name) ? decodeEntities(text) : text),
        );
      const gt = close === -1 ? -1 : html.indexOf('>', close);
      i = gt === -1 ? html.length : gt + 1;
      continue;
    }
    if (name === 'template') {
      // Children go into the template's content; `</template>` pops it.
      templateOwners.set(el.content, el);
      stack.push(el.content);
      continue;
    }
    stack.push(el);
  }
  return [...root.childNodes];
}

/** Parses a whole page (doctype, html, head, body). */
export function parseDocument(html: string): ServerDocument {
  const doc = new ServerDocument();
  const nodes = parseFragment(html, doc);
  const hasHtml = nodes.some((n) => n instanceof ServerElement && n.localName === 'html');
  if (hasHtml) {
    for (const n of nodes) doc.appendChild(n);
  } else {
    // Content without <html>: it goes into the body.
    for (const n of nodes) if (n.nodeType === DOCUMENT_TYPE_NODE) doc.appendChild(n);
    const body = doc.body;
    for (const n of nodes) if (n.nodeType !== DOCUMENT_TYPE_NODE) body.appendChild(n);
  }
  doc.ensureStructure();
  return doc;
}

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

export function escapeText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\u00a0/g, '&nbsp;');
}

/**
 * Escapes an attribute value. `<` and `>` are escaped too: browsers parse the
 * content of `<noscript>`, `<iframe>`, `<noembed>`, `<noframes>` and `<xmp>`
 * as raw text, where a `</noscript>` inside an attribute value would end the
 * element.
 */
export function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\u00a0/g, '&nbsp;');
}

/**
 * Content of a `<script>` or `<style>` element. It is not escaped, so an end
 * tag in it (`</style>` in bound CSS text) is broken up as `<\/style>`,
 * which can't end the element and means the same in CSS and JavaScript strings.
 */
function rawText(data: string): string {
  return data.replace(/<\/(script|style)/gi, '<\\/$1');
}

/** Elements under which the browser parses HTML again inside SVG or MathML. */
const HTML_INTEGRATION_POINTS = new Set([
  'foreignobject',
  'desc',
  'title',
  'mi',
  'mo',
  'mn',
  'ms',
  'mtext',
]);

/**
 * True inside `<svg>` or `<math>`, where the browser parses `<style>` content
 * as markup with entities rather than raw text.
 */
function inForeignContent(el: ServerElement): boolean {
  for (let n: ServerNode | null = el.parentNode; n instanceof ServerElement; n = n.parentNode) {
    if (HTML_INTEGRATION_POINTS.has(n.localName)) return false;
    if (n.localName === 'svg' || n.localName === 'math') return true;
  }
  return false;
}

/** Options for `serializeNode()`. */
export interface SerializeOptions {
  /** Comments to emit before a node (hydration markers). */
  readonly before?: (node: ServerNode) => readonly string[];
  /** Emit markers for empty text nodes and between adjacent text nodes, so the browser's parse keeps them. */
  readonly preserveText?: boolean;
}

/** A comment body that can't end the comment early. */
function safeComment(data: string): string {
  // `<` is escaped so a comment inside `<noscript>` (raw text in browsers)
  // can't contain `</noscript>`.
  return data
    .replace(/--!?>/g, '')
    .replace(/^>|^->/, '')
    .replace(/</g, '&lt;');
}

/**
 * Serializes a server DOM node and its descendants to an HTML string.
 * Shadow roots become declarative `<template shadowrootmode="open">` elements.
 */
export function serializeNode(node: ServerNode, options: SerializeOptions): string {
  let out = '';
  for (const marker of options.before?.(node) ?? []) out += `<!--${safeComment(marker)}-->`;
  switch (node.nodeType) {
    case TEXT_NODE: {
      const data = node instanceof ServerCharacterData ? node.data : '';
      const parentName = node.parentNode instanceof ServerElement ? node.parentNode.localName : '';
      if (data === '' && options.preserveText === true) return `${out}<!--lipi:t-->`;
      if (
        RAW_TEXT.has(parentName) &&
        node.parentNode instanceof ServerElement &&
        !inForeignContent(node.parentNode)
      )
        return out + rawText(data);
      return out + escapeText(data);
    }
    case COMMENT_NODE:
      return `${out}<!--${safeComment(node instanceof ServerCharacterData ? node.data : '')}-->`;
    case DOCUMENT_TYPE_NODE:
      return `${out}<!DOCTYPE ${node instanceof ServerDocumentType ? node.name : 'html'}>`;
    case DOCUMENT_NODE:
    case DOCUMENT_FRAGMENT_NODE:
      return out + serializeChildren(node, options);
    case ELEMENT_NODE: {
      if (!(node instanceof ServerElement)) return out;
      const el = node;
      let attrs = '';
      for (const [k, v] of el.attributeMap)
        attrs += v === '' ? ` ${k}=""` : ` ${k}="${escapeAttribute(v)}"`;
      if (VOID_ELEMENTS.has(el.localName)) return `${out}<${el.localName}${attrs}>`;
      let inner = '';
      if (el.shadowRoot !== null) {
        inner += `<template shadowrootmode="open">${serializeChildren(el.shadowRoot, options)}</template>`;
      }
      inner +=
        el.localName === 'template'
          ? serializeChildren(el.content, options)
          : serializeChildren(el, options);
      return `${out}<${el.localName}${attrs}>${inner}</${el.localName}>`;
    }
    default:
      return out;
  }
}

function serializeChildren(node: ServerNode, options: SerializeOptions): string {
  let out = '';
  let previous: ServerNode | null = null;
  for (const c of node.childNodes) {
    if (
      options.preserveText === true &&
      previous?.nodeType === TEXT_NODE &&
      c.nodeType === TEXT_NODE &&
      previous instanceof ServerCharacterData &&
      previous.data !== '' &&
      c instanceof ServerCharacterData &&
      c.data !== ''
    ) {
      out += '<!--lipi:s-->';
    }
    out += serializeNode(c, options);
    previous = c;
  }
  return out;
}

/**
 * Template directives: `<router-outlet>`, `[routerLink]`, `[routerLinkActive]`.
 */
import {
  computed,
  DestroyRef,
  Directive,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
  type Signal,
  type Type,
} from '@lipi-js/core';
import {
  claimHostAfter,
  createComponent,
  DEFAULT_HOST_TAG,
  type ComponentRef,
} from '@lipi-js/runtime';
import { getComponentDef } from '@lipi-js/core/internal';
import type { QueryParamsHandling } from './commands.js';
import { hasComponent } from './config.js';
import { Router, setRoutedComponent } from './router.js';
import { ActivatedRoute } from './state.js';
import { EXACT_MATCH, SUBSET_MATCH, type IsActiveMatchOptions, type UrlTree } from './url.js';

/** The nearest route at or below `route` that renders a component (skips componentless routes). */
function routeToRender(route: ActivatedRoute | null): ActivatedRoute | null {
  let r = route;
  while (r !== null && !hasComponent(r.routeConfig)) r = r.firstChild();
  return r;
}

/**
 * `<router-outlet />`: renders the component of the activated route at its
 * level, as the outlet's next sibling. A nested outlet (inside a routed
 * component) renders the child route. The first outlet starts the initial
 * navigation.
 */
@Directive({ selector: 'router-outlet', exportAs: 'outlet' })
export class RouterOutlet {
  /** Emits the component instance after it was created. */
  readonly activate = output<object>();
  /** Emits the component instance before it is destroyed. */
  readonly deactivate = output<object>();

  private readonly router = inject(Router);
  private readonly parentRoute = inject(ActivatedRoute);
  private readonly anchor = inject<ElementRef>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly current = signal<{
    route: ActivatedRoute;
    ref: ComponentRef<object>;
    injector: Injector;
  } | null>(null);

  /** The rendered component instance, or null. */
  readonly component: Signal<object | null> = computed(() => this.current()?.ref.instance ?? null);
  /** The route whose component is rendered, or null. */
  readonly activatedRoute: Signal<ActivatedRoute | null> = computed(
    () => this.current()?.route ?? null,
  );

  constructor() {
    const target = computed(() => routeToRender(this.parentRoute.firstChild()));
    effect(() => {
      const route = target();
      untracked(() => {
        this.render(route);
      });
    });
    inject(DestroyRef).onDestroy(() => {
      this.clear();
    });
    this.router.initialNavigation();
  }

  private render(route: ActivatedRoute | null): void {
    if (route === this.current()?.route) return;
    this.clear();
    const type = route?.component ?? null;
    if (route === null || type === null) return;
    const environment = route.snapshot.injector;
    const injector = new Injector([{ provide: ActivatedRoute, useValue: route }], this.injector, {
      kind: 'node',
      name: `route '${route.routeConfig?.path ?? ''}'`,
      ...(environment !== null ? { environment } : {}),
    });
    // Hydration: reuse the server-rendered host after the outlet.
    const tag = getComponentDef(type)?.hostTagName ?? DEFAULT_HOST_TAG;
    const existing = claimHostAfter(this.anchor, tag);
    let ref: ComponentRef<object>;
    try {
      ref = createComponent(type as Type<object>, {
        injector,
        parentOwner: null,
        ...(existing !== null ? { host: existing, removeHost: true } : {}),
      });
    } catch (error) {
      injector.destroy();
      throw error;
    }
    if (ref.hostElement.previousSibling !== this.anchor) this.anchor.after(ref.hostElement);
    setRoutedComponent(route, ref.instance);
    this.current.set({ route, ref, injector });
    this.activate.emit(ref.instance);
  }

  private clear(): void {
    const current = untracked(this.current);
    if (current === null) return;
    this.current.set(null);
    setRoutedComponent(current.route, null);
    try {
      this.deactivate.emit(current.ref.instance);
    } finally {
      try {
        current.ref.destroy();
      } finally {
        current.injector.destroy();
      }
    }
  }
}

/** Links found on an element, for a RouterLinkActive created on the same element later. */
const linkOnElement = new WeakMap<Element, RouterLink>();
const activeOnElement = new WeakMap<Element, RouterLinkActive>();

function isAnchor(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  return tag === 'a' || tag === 'area';
}

/**
 * `[routerLink]`: navigates on click. Relative links resolve against the
 * route of the component whose template contains the link. On `<a>`
 * elements it sets `href`, and leaves modified clicks (Ctrl/⌘/Shift/Alt,
 * middle button, `target="_blank"`) to the browser.
 *
 * ```html
 * <a routerLink="/users">Users</a>
 * <a [routerLink]="['../', user.id]" [queryParams]="{ tab: 'info' }">…</a>
 * ```
 */
@Directive({ selector: '[routerLink]' })
export class RouterLink {
  readonly routerLink = input<string | readonly unknown[] | null | undefined>();
  readonly queryParams = input<Readonly<Record<string, unknown>> | null>(null);
  readonly fragment = input<string | null>(null);
  readonly queryParamsHandling = input<QueryParamsHandling | null>(null);
  readonly replaceUrl = input<boolean>(false);
  readonly state = input<unknown>(undefined);
  /** Resolve relative links against this route instead of the enclosing one. */
  readonly relativeTo = input<ActivatedRoute | null>(null);

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly element = inject<ElementRef>(ElementRef).nativeElement;

  /** The link target, or null when `routerLink` is null/undefined. */
  readonly urlTree: Signal<UrlTree | null> = computed(() => {
    const link = this.routerLink();
    if (link === null || link === undefined) return null;
    return this.router.createUrlTree(typeof link === 'string' ? [link] : link, {
      relativeTo: this.relativeTo() ?? this.route,
      queryParams: this.queryParams(),
      fragment: this.fragment(),
      queryParamsHandling: this.queryParamsHandling(),
    });
  });

  constructor() {
    const el = this.element;
    if (isAnchor(el)) {
      effect(() => {
        const tree = this.urlTree();
        if (tree === null) el.removeAttribute('href');
        else el.setAttribute('href', this.router.externalUrl(tree));
      });
    }
    const onClick = (event: Event): void => {
      this.onClick(event as MouseEvent);
    };
    el.addEventListener('click', onClick);

    // Register with RouterLinkActive on this element or an ancestor.
    linkOnElement.set(el, this);
    const targets = new Set<RouterLinkActive>();
    const sameElement = activeOnElement.get(el);
    if (sameElement !== undefined) targets.add(sameElement);
    const ancestor = inject(RouterLinkActive, { optional: true });
    if (ancestor !== null) targets.add(ancestor);
    for (const t of targets) t.addLink(this);

    inject(DestroyRef).onDestroy(() => {
      el.removeEventListener('click', onClick);
      if (linkOnElement.get(el) === this) linkOnElement.delete(el);
      for (const t of targets) t.removeLink(this);
    });
  }

  private onClick(event: MouseEvent): void {
    const tree = untracked(this.urlTree);
    if (tree === null) return;
    if (isAnchor(this.element)) {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
        return;
      const target = this.element.getAttribute('target');
      if (target !== null && target !== '' && target !== '_self') return;
    }
    event.preventDefault();
    this.router
      .navigateByUrl(tree, {
        replaceUrl: untracked(this.replaceUrl),
        state: untracked(this.state),
      })
      .catch((error: unknown) => {
        console.error(error);
      });
  }
}

/** Options for `[routerLinkActiveOptions]`. `exact: true` requires the same path and query. */
export type RouterLinkActiveOptions = { readonly exact: boolean } | IsActiveMatchOptions;

/**
 * `[routerLinkActive]="'active'"`: adds the classes while a link on this
 * element or on a descendant element is active.
 *
 * ```html
 * <a routerLink="/users" routerLinkActive="active">Users</a>
 * <li routerLinkActive="open" #rla="routerLinkActive"><a routerLink="/admin">…</a></li>
 * ```
 */
@Directive({ selector: '[routerLinkActive]', exportAs: 'routerLinkActive' })
export class RouterLinkActive {
  readonly routerLinkActive = input<string | readonly string[]>('');
  readonly routerLinkActiveOptions = input<RouterLinkActiveOptions>({ exact: false });
  /** Sets `aria-current` to this value while active (e.g. `'page'`). */
  readonly ariaCurrentWhenActive = input<string | null>(null);

  private readonly router = inject(Router);
  private readonly element = inject<ElementRef>(ElementRef).nativeElement;
  private readonly parent = inject(RouterLinkActive, { optional: true, skipSelf: true });
  private readonly links = signal<readonly RouterLink[]>([]);

  /** Whether any registered link is active. */
  readonly isActive: Signal<boolean> = computed(() => {
    const options = this.routerLinkActiveOptions();
    const match: IsActiveMatchOptions =
      'exact' in options ? (options.exact ? EXACT_MATCH : SUBSET_MATCH) : options;
    return this.links().some((link) => {
      const tree = link.urlTree();
      return tree !== null && this.router.isActive(tree, match);
    });
  });

  constructor() {
    const el = this.element;
    activeOnElement.set(el, this);
    const own = linkOnElement.get(el);
    if (own !== undefined) this.addLink(own);
    let applied: string[] = [];
    effect(() => {
      const active = this.isActive();
      const value = this.routerLinkActive();
      const classes = (typeof value === 'string' ? value.split(/\s+/) : value).filter(
        (c) => c !== '',
      );
      const aria = this.ariaCurrentWhenActive();
      untracked(() => {
        for (const c of applied) el.classList.remove(c);
        applied = active ? classes : [];
        for (const c of applied) el.classList.add(c);
        if (aria !== null && active) el.setAttribute('aria-current', aria);
        else if (aria !== null) el.removeAttribute('aria-current');
      });
    });
    inject(DestroyRef).onDestroy(() => {
      if (activeOnElement.get(el) === this) activeOnElement.delete(el);
    });
  }

  /** @internal */
  addLink(link: RouterLink): void {
    if (!untracked(this.links).includes(link)) this.links.update((l) => [...l, link]);
    this.parent?.addLink(link);
  }

  /** @internal */
  removeLink(link: RouterLink): void {
    this.links.update((l) => l.filter((x) => x !== link));
    this.parent?.removeLink(link);
  }
}

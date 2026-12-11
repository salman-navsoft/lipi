/**
 * Built-in directives. New code can also use @if / @for / @switch blocks
 * (faster); these exist for familiarity and for template-driven patterns.
 */
import {
  computed,
  DestroyRef,
  Directive,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  TemplateRef,
  untracked,
  ViewContainerRef,
  type EmbeddedViewRef,
  type Signal,
} from '@lipi-js/core';

/** Template context of a view created by `NgIf`; both fields hold the current condition value. */
export interface NgIfContext<T> {
  $implicit: T;
  ngIf: T;
}

/** `*ngIf="cond; else other"`, `*ngIf="user() as u"`. */
@Directive({ selector: '[ngIf]' })
export class NgIf<T = unknown> {
  ngIf = input<T>();
  ngIfThen = input<TemplateRef<NgIfContext<T>> | null>(null);
  ngIfElse = input<TemplateRef<NgIfContext<T>> | null>(null);
  private readonly container = inject(ViewContainerRef);
  private readonly template = inject(TemplateRef) as TemplateRef<NgIfContext<T>>;
  private current: TemplateRef<NgIfContext<T>> | null = null;
  private view: EmbeddedViewRef<NgIfContext<T>> | null = null;

  constructor() {
    effect(() => {
      const condition = this.ngIf() as T;
      const target = condition ? (this.ngIfThen() ?? this.template) : this.ngIfElse();
      untracked(() => {
        if (target !== this.current) {
          this.container.clear();
          this.current = target;
          this.view = target
            ? this.container.createEmbeddedView(target, { $implicit: condition, ngIf: condition })
            : null;
        } else if (this.view) {
          this.view.context.$implicit = condition;
          this.view.context.ngIf = condition;
        }
      });
    });
  }
}

/** Template context of each view created by `NgFor`: the item, its position and the whole list. */
export interface NgForContext<T> {
  $implicit: T;
  ngForOf: readonly T[];
  index: number;
  count: number;
  first: boolean;
  last: boolean;
  even: boolean;
  odd: boolean;
}

/**
 * A `trackBy` function for `*ngFor`. Declared with method syntax so a function
 * typed for the actual item type is accepted (template type-checking sees the
 * directive's `T` as `unknown`).
 */
export interface NgForTrackByFunction<T> {
  trackBy(index: number, item: T): unknown;
}

/** `*ngFor="let item of items; let i = index; trackBy: byId"`. */
@Directive({ selector: '[ngFor][ngForOf]' })
export class NgFor<T> {
  ngForOf = input<Iterable<T> | null | undefined>();
  ngForTrackBy = input<NgForTrackByFunction<T>['trackBy'] | null>(null);
  ngForTemplate = input<TemplateRef<NgForContext<T>> | null>(null);
  private readonly container = inject(ViewContainerRef);
  private readonly template = inject(TemplateRef) as TemplateRef<NgForContext<T>>;
  private views: { key: unknown; view: EmbeddedViewRef<NgForContext<T>> }[] = [];
  private usedTemplate: TemplateRef<NgForContext<T>> | null = null;

  constructor() {
    effect(() => {
      const source = this.ngForOf();
      const list = source == null ? [] : Array.from(source);
      const trackBy = this.ngForTrackBy() ?? ((_: number, item: T) => item);
      const template = this.ngForTemplate() ?? this.template;
      untracked(() => {
        this.update(list, trackBy, template);
      });
    });
  }

  private update(
    list: readonly T[],
    trackBy: (index: number, item: T) => unknown,
    template: TemplateRef<NgForContext<T>>,
  ): void {
    if (template !== this.usedTemplate) {
      this.container.clear();
      this.views = [];
      this.usedTemplate = template;
    }
    // Reusable views by key (a key may occur several times).
    const pool = new Map<unknown, EmbeddedViewRef<NgForContext<T>>[]>();
    for (const entry of this.views) {
      const queue = pool.get(entry.key);
      if (queue) queue.push(entry.view);
      else pool.set(entry.key, [entry.view]);
    }
    const next: { key: unknown; view: EmbeddedViewRef<NgForContext<T>> | null }[] = list.map(
      (item, i) => {
        const key = trackBy(i, item);
        return { key, view: pool.get(key)?.shift() ?? null };
      },
    );
    const reused = new Set(next.map((e) => e.view));
    // Destroy views that are no longer needed.
    for (const entry of this.views) {
      if (!reused.has(entry.view)) this.container.remove(this.container.indexOf(entry.view));
    }
    const count = list.length;
    next.forEach((entry, i) => {
      const item = list[i] as T;
      const context: NgForContext<T> = {
        $implicit: item,
        ngForOf: list,
        index: i,
        count,
        first: i === 0,
        last: i === count - 1,
        even: i % 2 === 0,
        odd: i % 2 === 1,
      };
      if (entry.view === null) {
        entry.view = this.container.createEmbeddedView(template, context, i);
      } else {
        Object.assign(entry.view.context, context);
        if (this.container.indexOf(entry.view) !== i) this.container.move(entry.view, i);
      }
    });
    this.views = next as { key: unknown; view: EmbeddedViewRef<NgForContext<T>> }[];
  }
}

function classSet(value: unknown): Set<string> {
  const out = new Set<string>();
  const add = (names: string): void => {
    for (const c of names.split(/\s+/)) if (c) out.add(c);
  };
  if (typeof value === 'string') {
    add(value);
  } else if (Array.isArray(value) || value instanceof Set) {
    for (const c of value as Iterable<unknown>) if (typeof c === 'string') add(c);
  } else if (value !== null && typeof value === 'object') {
    // In order, as in Angular: `{ 'a b': true, a: false }` is `b`.
    for (const [names, on] of Object.entries(value)) {
      for (const c of names.split(/\s+/)) {
        if (!c) continue;
        if (on) out.add(c);
        else out.delete(c);
      }
    }
  }
  return out;
}

/** `[ngClass]="'a b' | ['a'] | { a: cond }"`. */
@Directive({ selector: '[ngClass]' })
export class NgClass {
  ngClass = input<unknown>(null);
  private readonly element = (inject(ElementRef) as ElementRef<HTMLElement>).nativeElement;

  constructor() {
    let previous = new Set<string>();
    effect(() => {
      const next = classSet(this.ngClass());
      untracked(() => {
        for (const c of previous) if (!next.has(c)) this.element.classList.remove(c);
        for (const c of next) if (!previous.has(c)) this.element.classList.add(c);
        previous = next;
      });
    });
  }
}

/** `[ngStyle]="{ 'width.px': w, color: c }"`. */
@Directive({ selector: '[ngStyle]' })
export class NgStyle {
  ngStyle = input<Record<string, unknown> | null>(null);
  private readonly element = (inject(ElementRef) as ElementRef<HTMLElement>).nativeElement;

  constructor() {
    let previous = new Map<string, string>();
    effect(() => {
      const next = new Map<string, string>();
      for (const [key, raw] of Object.entries(this.ngStyle() ?? {})) {
        if (raw === null || raw === undefined || raw === '') continue;
        const [prop, unit] = key.split('.') as [string, string | undefined];
        const name = prop.startsWith('--')
          ? prop
          : prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
        // eslint-disable-next-line @typescript-eslint/no-base-to-string -- style values are stringified, like [style.x] bindings
        next.set(name, `${String(raw)}${unit ?? ''}`);
      }
      untracked(() => {
        for (const name of previous.keys())
          if (!next.has(name)) this.element.style.removeProperty(name);
        for (const [name, value] of next)
          if (previous.get(name) !== value) this.element.style.setProperty(name, value);
        previous = next;
      });
    });
  }
}

/** `<div [ngSwitch]="mode">` with `*ngSwitchCase` / `*ngSwitchDefault` children. */
@Directive({ selector: '[ngSwitch]' })
export class NgSwitch {
  ngSwitch = input<unknown>();
  private readonly cases = signal<readonly Signal<boolean>[]>([]);
  /** @internal True if any case currently matches. */
  readonly anyMatch = computed(() => this.cases().some((matches) => matches()));

  /** @internal Returns a function that unregisters the case (when it is destroyed). */
  register(matches: Signal<boolean>): () => void {
    this.cases.update((list) => [...list, matches]);
    return () => {
      this.cases.update((list) => list.filter((m) => m !== matches));
    };
  }
}

function toggleView(
  container: ViewContainerRef,
  template: TemplateRef<object>,
  show: Signal<boolean>,
): void {
  effect(() => {
    const visible = show();
    untracked(() => {
      if (visible && container.length === 0) container.createEmbeddedView(template);
      else if (!visible && container.length > 0) container.clear();
    });
  });
}

/** `*ngSwitchCase="value"`: rendered when the parent ngSwitch value === value. */
@Directive({ selector: '[ngSwitchCase]' })
export class NgSwitchCase {
  ngSwitchCase = input<unknown>();
  private readonly parent = inject(NgSwitch);

  constructor() {
    const matches = computed(() => this.parent.ngSwitch() === this.ngSwitchCase());
    inject(DestroyRef).onDestroy(this.parent.register(matches));
    toggleView(inject(ViewContainerRef), inject(TemplateRef) as TemplateRef<object>, matches);
  }
}

/** `*ngSwitchDefault`: rendered when no case matches. */
@Directive({ selector: '[ngSwitchDefault]' })
export class NgSwitchDefault {
  constructor() {
    const parent = inject(NgSwitch);
    toggleView(
      inject(ViewContainerRef),
      inject(TemplateRef) as TemplateRef<object>,
      computed(() => !parent.anyMatch()),
    );
  }
}

/** `*ngTemplateOutlet="tpl; context: ctx"`: renders a TemplateRef. */
@Directive({ selector: '[ngTemplateOutlet]' })
export class NgTemplateOutlet {
  ngTemplateOutlet = input<TemplateRef<object> | null>(null);
  ngTemplateOutletContext = input<object | null>(null);
  private readonly container = inject(ViewContainerRef);

  constructor() {
    let current: TemplateRef<object> | null = null;
    let view: EmbeddedViewRef<object> | null = null;
    effect(() => {
      const template = this.ngTemplateOutlet();
      const context = this.ngTemplateOutletContext() ?? {};
      untracked(() => {
        if (template !== current) {
          this.container.clear();
          current = template;
          view = template ? this.container.createEmbeddedView(template, { ...context }) : null;
        } else if (view) {
          Object.assign(view.context, context);
        }
      });
    });
  }
}

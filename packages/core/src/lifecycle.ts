/**
 * Component lifecycle hooks (ARCHITECTURE §5.3). Implement the interfaces to
 * get type checking; LIPI calls the methods if they exist.
 *
 * Order: constructor → ngOnChanges (if inputs were bound) → ngOnInit →
 * ngAfterViewInit → … ngOnChanges on later input changes … → ngOnDestroy.
 */

/** One input's change, passed to `ngOnChanges`. */
export interface SimpleChange<T = unknown> {
  readonly previousValue: T | undefined;
  readonly currentValue: T;
  /** True the first time the input receives a value from its parent. */
  readonly firstChange: boolean;
}

/** Changes keyed by the input's class field name. */
export type SimpleChanges = Record<string, SimpleChange>;

/** Lifecycle hook interface for reacting to changes of bound inputs via `ngOnChanges`. */
export interface OnChanges {
  /** Called before `ngOnInit` (if inputs were bound) and whenever bound inputs change. */
  ngOnChanges(changes: SimpleChanges): void;
}

/** Lifecycle hook interface for one-time initialization via `ngOnInit`. */
export interface OnInit {
  /** Called once, after the initial input values are set. Required inputs are readable here. */
  ngOnInit(): void;
}

/** Lifecycle hook interface for work after the view is created via `ngAfterViewInit`. */
export interface AfterViewInit {
  /** Called once, after the component's view has been created and inserted. */
  ngAfterViewInit(): void;
}

/** Lifecycle hook interface for cleanup via `ngOnDestroy`. */
export interface OnDestroy {
  /** Called once, before the component's effects and listeners are disposed. */
  ngOnDestroy(): void;
}

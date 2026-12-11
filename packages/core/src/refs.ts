/**
 * References to rendered structure, available to directives through
 * injection. The runtime provides the implementations.
 */
import { InjectionToken, type Injector } from '@lipi-js/di';

/** Wraps the DOM node a directive or component is attached to. */
export class ElementRef<T = Element> {
  readonly nativeElement: T;
  constructor(nativeElement: T) {
    this.nativeElement = nativeElement;
  }
}

/** A view created from a template (`<ng-template>` or `*directive`). */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- public generic API (context type)
export abstract class EmbeddedViewRef<C = Record<string, unknown>> {
  /**
   * The view's context. Assigning a property (`ref.context.$implicit = x`)
   * updates the bindings that read it.
   */
  abstract readonly context: C;
  abstract readonly rootNodes: readonly Node[];
  abstract readonly destroyed: boolean;
  abstract destroy(): void;
}

/** A template that can be rendered any number of times. */

export abstract class TemplateRef<C = Record<string, unknown>> {
  /** Renders the template (not yet inserted into the DOM). */
  abstract createEmbeddedView(context?: C): EmbeddedViewRef<C>;
}

/** A location where views can be inserted: next to an `<ng-template>`. */
export abstract class ViewContainerRef {
  abstract readonly length: number;
  /** Renders `templateRef` and inserts it at `index` (default: the end). */
  abstract createEmbeddedView<C>(
    templateRef: TemplateRef<C>,
    context?: C,
    index?: number,
  ): EmbeddedViewRef<C>;
  abstract insert(view: EmbeddedViewRef<unknown>, index?: number): EmbeddedViewRef<unknown>;
  abstract move(view: EmbeddedViewRef<unknown>, index: number): EmbeddedViewRef<unknown>;
  abstract indexOf(view: EmbeddedViewRef<unknown>): number;
  abstract get(index: number): EmbeddedViewRef<unknown> | null;
  /** Destroys the view at `index` (default: the last one). */
  abstract remove(index?: number): void;
  /** Removes the view at `index` from the container without destroying it. */
  abstract detach(index?: number): EmbeddedViewRef<unknown> | null;
  /** Destroys every view. */
  abstract clear(): void;
}

/** The component on an element, as seen by directives on the same element. */
export interface HostComponent {
  readonly instance: object;
  /** The component's own injector (its `providers`). */
  readonly injector: Injector;
}

/**
 * @internal Provided on an element's injector once the element's component
 * exists. Directives on the element read it with
 * `injector.get(HOST_COMPONENT, { self: true, optional: true })` from
 * `ngAfterViewInit` on (the runtime runs their `ngAfterViewInit` after the
 * component is created).
 */
export const HOST_COMPONENT = new InjectionToken<HostComponent>('HOST_COMPONENT');

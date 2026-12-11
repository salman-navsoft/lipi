import { defineComponent, setComponentDef } from './definition.js';
import type { ComponentMetadata } from './metadata.js';

/**
 * Marks a class as a LIPI component.
 *
 * ```ts
 * @Component({
 *   selector: 'app-home',
 *   templateUrl: './home.component.html',
 *   styleUrl: './home.component.css',
 * })
 * export class HomeComponent {
 *   title = 'Hello LIPI';
 * }
 * ```
 *
 * Uses TC39 standard decorators (ADR-004). Projects must not enable
 * `experimentalDecorators`.
 */
export function Component(metadata: ComponentMetadata) {
  return <T extends new (...args: never[]) => unknown>(
    target: T,
    context: ClassDecoratorContext<T>,
  ): void => {
    if (typeof context !== 'object' || (context as { kind?: unknown } | null)?.kind !== 'class') {
      throw new Error(
        "LIPI-C001: @Component must be applied to a class using standard decorators. Remove 'experimentalDecorators' from your tsconfig.",
      );
    }
    setComponentDef(defineComponent(target as never, metadata));
  };
}

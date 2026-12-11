/**
 * @lipi-js/animations — enter and leave animations for elements.
 *
 * ```html
 * @if (open()) {
 *   <div class="panel" animateEnter="fade-in" animateLeave="fade-out">…</div>
 * }
 * ```
 *
 * With classes, define CSS `@keyframes` animations for them; the class is
 * added, and the element is removed (leave) or the class removed (enter)
 * when the animation ends. Or pass a function that starts a Web Animation:
 * `[animateLeave]="slideOut"` with `slideOut = (el) => el.animate([...], 200)`.
 */
import {
  DestroyRef,
  Directive,
  ElementRef,
  inject,
  InjectionToken,
  input,
  PLATFORM,
  untracked,
  type AfterViewInit,
  type Provider,
} from '@lipi-js/core';
import { isHydrating, registerLeaveAnimation } from '@lipi-js/runtime';

/**
 * Class names (space-separated or a list), or a function that animates the
 * element: return a Web Animation (awaited via `finished`) or a Promise.
 */
export type AnimationSpec =
  | string
  | readonly string[]
  | ((element: Element) => Animation | Promise<unknown> | undefined)
  | null
  | undefined;

/** True disables all enter/leave animations (elements appear and go at once). */
export const ANIMATIONS_DISABLED = new InjectionToken<boolean>('ANIMATIONS_DISABLED', {
  providedIn: 'root',
  factory: () => false,
});

/** Turns animations off, e.g. in tests. */
export function provideNoopAnimations(): Provider[] {
  return [{ provide: ANIMATIONS_DISABLED, useValue: true }];
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Seconds/milliseconds list → milliseconds. */
function times(value: string): number[] {
  return value
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => (t.endsWith('ms') ? parseFloat(t) : parseFloat(t) * 1000) || 0);
}

/** The longest CSS animation or transition on `el` (duration + delay, × iterations), in ms. */
export function cssDuration(el: Element): number {
  if (typeof getComputedStyle !== 'function') return 0;
  const style = getComputedStyle(el);
  const longest = (durations: number[], delays: number[], counts: number[] = []): number =>
    Math.max(
      0,
      ...durations.map(
        (d, i) =>
          d * (counts[i % (counts.length || 1)] ?? 1) + (delays[i % (delays.length || 1)] ?? 0),
      ),
    );
  const counts = (style.animationIterationCount || '1')
    .split(',')
    .map((c) => (c.trim() === 'infinite' ? 1 : parseFloat(c) || 1));
  return Math.max(
    longest(times(style.animationDuration || '0s'), times(style.animationDelay || '0s'), counts),
    longest(times(style.transitionDuration || '0s'), times(style.transitionDelay || '0s')),
  );
}

/** Runs `spec` on `el`; with classes, removes them afterwards unless `keepClasses`. */
export async function playAnimation(
  el: Element,
  spec: AnimationSpec,
  keepClasses: boolean,
): Promise<void> {
  if (spec === null || spec === undefined || spec === '') return;
  if (typeof spec === 'function') {
    const result = spec(el);
    if (result && typeof (result as Animation).finished === 'object') {
      await (result as Animation).finished.catch(() => undefined);
    } else if (result instanceof Promise) {
      await result.catch(() => undefined);
    }
    return;
  }
  const classes = (typeof spec === 'string' ? spec.split(/\s+/) : [...spec]).filter(Boolean);
  el.classList.add(...classes);
  const duration = cssDuration(el);
  if (duration > 0) {
    await new Promise<void>((resolve) => {
      const done = (event?: Event): void => {
        if (event && event.target !== el) return;
        el.removeEventListener('animationend', done);
        el.removeEventListener('transitionend', done);
        clearTimeout(timer);
        resolve();
      };
      el.addEventListener('animationend', done);
      el.addEventListener('transitionend', done);
      // Fallback when no end event fires (e.g. the animation was overridden).
      const timer = setTimeout(done, duration + 50);
    });
  }
  if (!keepClasses) el.classList.remove(...classes);
}

function animationsOff(): boolean {
  return inject(ANIMATIONS_DISABLED) || inject(PLATFORM) === 'server';
}

/** Animates the element when it is added (not on the server, nor when hydrating). */
@Directive({ selector: '[animateEnter]' })
export class AnimateEnter implements AfterViewInit {
  readonly animateEnter = input<AnimationSpec>();
  private readonly element = inject<ElementRef>(ElementRef).nativeElement;
  private readonly off = animationsOff();

  ngAfterViewInit(): void {
    if (this.off || isHydrating() || prefersReducedMotion()) return;
    const spec = untracked(this.animateEnter);
    // After the view is inserted into the document.
    queueMicrotask(() => {
      if (this.element.isConnected) void playAnimation(this.element, spec, false);
    });
  }
}

/** Animates the element before it is removed with its view; removal waits for it. */
@Directive({ selector: '[animateLeave]' })
export class AnimateLeave {
  readonly animateLeave = input<AnimationSpec>();
  private readonly element = inject<ElementRef>(ElementRef).nativeElement;

  constructor() {
    if (animationsOff()) return;
    const unregister = registerLeaveAnimation(this.element, () =>
      prefersReducedMotion()
        ? Promise.resolve()
        : playAnimation(this.element, untracked(this.animateLeave), true),
    );
    inject(DestroyRef).onDestroy(unregister);
  }
}

/** `imports: [ANIMATIONS]` adds both directives. */
export const ANIMATIONS = [AnimateEnter, AnimateLeave] as const;

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';

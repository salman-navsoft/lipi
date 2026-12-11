# @lipi-js/animations

Enter and leave animations for elements, with CSS classes or the Web
Animations API.

Dependencies: `@lipi-js/core`, `@lipi-js/runtime`.

```ts
@Component({
  imports: [ANIMATIONS], // AnimateEnter + AnimateLeave
  template: `
    @if (open()) {
      <div class="panel" animateEnter="fade-in" animateLeave="fade-out">…</div>
    }
  `,
  styles: [`
    @keyframes fade { from { opacity: 0 } to { opacity: 1 } }
    .fade-in { animation: fade 200ms ease-out; }
    .fade-out { animation: fade 200ms ease-in reverse; }
  `],
})
```

- **`animateEnter`**: when the element is added, the classes are applied
  and removed once the animation ends.
- **`animateLeave`**: when the element's view is destroyed (`@if` turns
  false, an `@for` row goes away, `*ngIf`, …), the classes are applied and
  the view's nodes stay in the DOM until the animation ends. New content
  renders meanwhile.
- **Function form:** a function instead of classes,
  `[animateLeave]="slideOut"` with
  `slideOut = (el: Element) => el.animate([{ transform: 'none' }, { transform: 'translateX(100%)' }], 200)`.
  It is awaited through the returned `Animation`'s `finished`, or a returned
  Promise.
- **When the animation ends:** on `animationend`/`transitionend`, or after
  the computed CSS duration (duration + delay, × iterations) as a fallback.
  Classes on a newly added element can't start a CSS transition (there's
  no previous state), so use `@keyframes` for enter animations.
- **No animation** on the server, while hydrating (the server's content is
  already visible), with `prefers-reduced-motion: reduce`, or with
  `provideNoopAnimations()` (useful in tests).

## Not included

Animation of a component when its host is removed outside a view (e.g. a
routed component replaced by the outlet), animation sequences or
staggering, and Angular's `@angular/animations` DSL (`trigger`, `state`,
`transition`).

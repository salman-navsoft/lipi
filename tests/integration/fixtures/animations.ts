import { Component, signal } from '@lipi-js/core';
import { ANIMATIONS, type AnimationSpec } from '@lipi-js/animations';

/** Animation functions the test controls. */
export const calls: string[] = [];
const pending: (() => void)[] = [];
/** Ends every leave animation started so far. */
export function finishLeave(): void {
  for (const resolve of pending.splice(0)) resolve();
}

export const enterFn: AnimationSpec = (el) => {
  calls.push(`enter ${el.id} connected=${String(el.isConnected)}`);
  return undefined;
};
export const leaveFn: AnimationSpec = (el) => {
  calls.push(`leave ${el.id}`);
  return new Promise<void>((resolve) => {
    pending.push(resolve);
  });
};

@Component({
  selector: 'x-animated',
  imports: [ANIMATIONS],
  template: `
    @if (open()) {
      <div id="panel" [animateEnter]="enter" [animateLeave]="leave">panel</div>
    } @else {
      <p id="closed">closed</p>
    }
    <ul>
      @for (item of items(); track item) {
        <li [id]="'item-' + item" [animateLeave]="leave">{{ item }}</li>
      }
    </ul>
  `,
})
export class AnimatedComponent {
  readonly open = signal(true);
  readonly items = signal(['a', 'b']);
  readonly enter = enterFn;
  readonly leave = leaveFn;
}

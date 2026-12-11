/**
 * Components compiled by the LIPI Vite plugin for the integration tests.
 * (Files under tests/ are compiled; see vitest.config.ts.)
 */
import { Component, ViewEncapsulation, input, model, output, signal } from '@lipi-js/core';

@Component({
  selector: 'x-bindings',
  template: `
    <p id="text">Hello {{ name() }}, you are {{ age }} ({{ missing }})</p>
    <input id="prop" [value]="name()" [disabled]="locked()" />
    <div id="attr" [attr.aria-label]="label()" [attr.data-x]="null"></div>
    <div id="cls" class="static" [class.on]="on()" [class]="classes()"></div>
    <div id="sty" [style.width.px]="width()" [style.color]="color()" [style]="extraStyle()"></div>
    <a id="link" [href]="url()">link</a>
    <button id="btn" (click)="clicked($event)">click</button>
    <input id="key" (keydown.enter)="enter()" (keydown.control.k)="ctrlK()" />
  `,
})
export class BindingsComponent {
  name = signal('Ada');
  age = 36;
  missing: string | null = null;
  locked = signal(false);
  label = signal<string | null>('Label');
  on = signal(false);
  classes = signal<unknown>('a b');
  width = signal(10);
  color = signal('red');
  extraStyle = signal<Record<string, string>>({ 'margin-top': '1px' });
  url = signal('https://example.com/');
  events: string[] = [];
  clicked(e: Event) {
    this.events.push(`click:${e.type}`);
  }
  enter() {
    this.events.push('enter');
  }
  ctrlK() {
    this.events.push('ctrl+k');
  }
}

@Component({
  selector: 'x-blocks',
  template: `
    @if (user(); as u) {
      <b id="user">{{ u.name }}</b>
    } @else if (loading()) {
      <i>loading</i>
    } @else {
      <i>nobody</i>
    }
    <ul>
      @for (
        item of items();
        track item;
        let i = $index, first = $first, last = $last, even = $even, odd = $odd, n = $count
      ) {
        <li>{{ i }}:{{ item }}:{{ first }}:{{ last }}:{{ even }}:{{ odd }}:{{ n }}:{{ $index }}</li>
      } @empty {
        <li class="empty">empty</li>
      }
    </ul>
    @switch (mode()) {
      @case ('a') {
        <span id="mode">A</span>
      }
      @case ('b') {
        <span id="mode">B</span>
      }
      @default {
        <span id="mode">other</span>
      }
    }
    @let total = items().length * 2;
    <span id="total">{{ total }}</span>
    <p id="inline-let">Hello @let n = mode(); {{ n }}</p>
    <p id="lets">@let a = items().length; @let b = a + 1; {{ b }}</p>
  `,
})
export class BlocksComponent {
  user = signal<{ name: string } | null>(null);
  loading = signal(false);
  items = signal<string[]>(['x', 'y', 'z']);
  mode = signal('a');
}

@Component({
  selector: 'x-plain',
  template: `
    <span id="count">{{ count }}</span>
    <button id="inc" (click)="count = count + 1">+</button>
    <span id="later">{{ later }}</span>
    <input #box id="box" value="typed" />
    <button id="copy" (click)="copied = box.value">copy</button>
    <span id="copied">{{ copied }}</span>
  `,
})
export class PlainFieldsComponent {
  count = 0;
  later = 'before';
  copied = '';
}

@Component({
  selector: 'x-child',
  template: `<span class="child">{{ label() }}|{{ value() }}</span
    ><button class="child-btn" (click)="pick()">pick</button>`,
})
export class ChildComponent {
  label = input('default');
  value = model(0);
  picked = output<string>();
  pick() {
    this.value.update((v) => v + 1);
    this.picked.emit(this.label());
  }
}

@Component({
  selector: 'x-parent',
  imports: [ChildComponent],
  template: `
    <x-child label="static" />
    <x-child
      #c
      [label]="dynamic()"
      [(value)]="shared"
      (picked)="log.push($event)"
      [class.host-class]="true"
    />
    <span id="shared">{{ shared() }}</span>
    <span id="ref">{{ c.label() }}</span>
  `,
})
export class ParentComponent {
  dynamic = signal('dyn');
  shared = signal(5);
  log: string[] = [];
}

@Component({
  selector: 'x-whitespace',
  template: `
    <div id="ws">
      <b>a</b> <i>b</i>
      text with spaces
    </div>
    <pre id="pre">
  keep
   this  </pre>
  `,
})
export class WhitespaceComponent {}

@Component({
  selector: 'x-emulated',
  template: '<p class="styled">e</p>',
  styles: ['.styled { color: rgb(1, 2, 3); }', ':host { display: block; }'],
})
export class EmulatedComponent {}

@Component({
  selector: 'x-global',
  template: '<p class="global-styled">g</p>',
  styles: ['.global-styled { color: rgb(4, 5, 6); }'],
  encapsulation: ViewEncapsulation.None,
})
export class GlobalStylesComponent {}

@Component({
  selector: 'x-shadow',
  template: '<p class="shadowed">s</p>',
  styles: ['.shadowed { color: rgb(7, 8, 9); }'],
  encapsulation: ViewEncapsulation.ShadowDom,
})
export class ShadowComponent {}

/** Blocks inside SVG: their elements must be SVG elements. */
@Component({
  selector: 'x-svg-blocks',
  template: `
    <svg id="chart" width="10" height="10">
      @if (dot()) {
        <circle r="1" />
      }
      @for (x of bars(); track $index) {
        <rect [attr.x]="x" width="1" height="1" />
      }
      <foreignObject>
        @if (dot()) {
          <p id="html-in-svg">html</p>
        }
      </foreignObject>
    </svg>
  `,
})
export class SvgBlocksComponent {
  dot = signal(true);
  bars = signal([1, 2]);
}

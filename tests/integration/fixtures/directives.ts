import {
  Component,
  Directive,
  ElementRef,
  Injectable,
  Pipe,
  effect,
  inject,
  input,
  output,
  signal,
  type PipeTransform,
} from '@lipi-js/core';
import {
  CurrencyPipe,
  DatePipe,
  DecimalPipe,
  NgClass,
  NgFor,
  NgIf,
  NgStyle,
  NgSwitch,
  NgSwitchCase,
  NgSwitchDefault,
  NgTemplateOutlet,
  UpperCasePipe,
} from '@lipi-js/common';

@Injectable({ providedIn: 'root' })
export class Palette {
  fallback = 'rgb(255, 255, 0)';
}

/** Attribute directive: input (aliased to the selector), ElementRef, output, exportAs. */
@Directive({ selector: '[appHighlight]', exportAs: 'highlight' })
export class Highlight {
  color = input<string | null>(null, { alias: 'appHighlight' });
  changed = output<string>();
  private readonly el = inject(ElementRef) as ElementRef<HTMLElement>;
  private readonly palette = inject(Palette);
  applied = '';
  constructor() {
    effect(() => {
      this.applied = this.color() || this.palette.fallback;
      this.el.nativeElement.style.backgroundColor = this.applied;
      this.changed.emit(this.applied);
    });
  }
}

export const Stats = { transforms: 0, destroyed: 0 };

@Pipe({ name: 'shout' })
export class ShoutPipe implements PipeTransform {
  transform(value: unknown, suffix = '!'): string {
    Stats.transforms++;
    return `${String(value).toUpperCase()}${suffix}`;
  }
  ngOnDestroy() {
    Stats.destroyed++;
  }
}

@Pipe({ name: 'reversed', pure: false })
export class ReversedPipe implements PipeTransform {
  transform(value: readonly unknown[]): unknown[] {
    return [...value].reverse();
  }
}

@Component({
  selector: 'x-directives',
  imports: [
    Highlight,
    NgIf,
    NgFor,
    NgClass,
    NgStyle,
    NgSwitch,
    NgSwitchCase,
    NgSwitchDefault,
    NgTemplateOutlet,
  ],
  template: `
    <p id="hl" [appHighlight]="color()" #h="highlight" (changed)="log.push($event)">x</p>
    <span id="applied">{{ h.applied }}</span>

    <div id="if">
      <b *ngIf="user() as u; else nobody">{{ u.name }}</b>
      <ng-template #nobody><i>nobody</i></ng-template>
    </div>

    <ul id="for">
      <li *ngFor="let item of items(); let i = index; let last = last; trackBy: byId">
        {{ i }}:{{ item.label }}:{{ last }}
      </li>
    </ul>

    <div id="cls" [ngClass]="classes()" [ngStyle]="styles()"></div>

    <div id="switch" [ngSwitch]="mode()">
      <span *ngSwitchCase="'a'">A</span>
      <span *ngSwitchCase="'b'">B</span>
      @if (withC()) {
        <span *ngSwitchCase="'c'">C</span>
      }
      <span *ngSwitchDefault>default</span>
    </div>

    <ng-template #greet let-name let-punct="punctuation">Hello {{ name }}{{ punct }}</ng-template>
    <div id="outlet">
      <ng-container *ngTemplateOutlet="greet; context: { $implicit: who(), punctuation: '!' }" />
    </div>

    <ng-container *ngIf="showGroup()"><em id="g1">one</em><em id="g2">two</em></ng-container>
  `,
})
export class DirectivesComponent {
  color = signal<string | null>('rgb(0, 128, 0)');
  log: string[] = [];
  user = signal<{ name: string } | null>(null);
  items = signal([
    { id: 1, label: 'a' },
    { id: 2, label: 'b' },
  ]);
  byId = (_: number, item: { id: number }) => item.id;
  withC = signal(true);
  classes = signal<unknown>({ on: true, off: false });
  styles = signal<Record<string, unknown>>({ 'width.px': 10 });
  mode = signal('a');
  who = signal('Ada');
  showGroup = signal(false);
}

@Component({
  selector: 'x-pipes',
  imports: [UpperCasePipe, DecimalPipe, CurrencyPipe, DatePipe, ShoutPipe, ReversedPipe],
  template: `
    <span id="upper">{{ name() | uppercase }}</span>
    <span id="number">{{ 3.14159 | number: '1.0-2' }}</span>
    <span id="currency">{{ price() | currency: 'EUR' }}</span>
    <span id="date">{{ when | date: 'yyyy-MM-dd HH:mm' : 'UTC' }}</span>
    <span id="shout">{{ name() | shout: '?' }}</span>
    <span id="chain">{{ name() | shout | uppercase }}</span>
    <span id="impure">{{ list | reversed }}</span>
    @if (show()) {
      <span id="inner">{{ name() | shout }}</span>
    }
  `,
})
export class PipesComponent {
  name = signal('ada');
  price = signal(9.5);
  when = Date.UTC(2026, 11, 2, 7, 5);
  list = [1, 2, 3];
  show = signal(true);
}

@Component({
  selector: 'x-card',
  template: `
    <header><ng-content select="[card-title]" /></header>
    @if (open()) {
      <section class="body"><ng-content /></section>
    }
    <footer><ng-content select=".actions" /></footer>
  `,
})
export class CardComponent {
  open = input(true);
}

@Component({
  selector: 'x-projection',
  imports: [CardComponent],
  template: `
    <x-card [open]="open()">
      <h2 card-title>{{ title() }}</h2>
      <p class="content">Body {{ count() }}</p>
      <input class="state" />
      <button class="actions" (click)="count.set(count() + 1)">+</button>
    </x-card>
  `,
})
export class ProjectionComponent {
  title = signal('Title');
  count = signal(0);
  open = signal(true);
}

/** Directives on one element injecting each other, in either attribute order. */
@Directive({ selector: '[appValue]' })
export class ValueDir {
  readonly value = input('', { alias: 'appValue' });
}

@Directive({ selector: '[appReader]', exportAs: 'reader' })
export class ReaderDir {
  readonly source = inject(ValueDir);
  /** The nearest ReaderDir on an ancestor element (skipSelf skips this element). */
  readonly outer = inject(ReaderDir, { optional: true, skipSelf: true });
}

@Directive({ selector: '[appLoopA]' })
export class LoopA {
  constructor() {
    inject(LoopB);
  }
}

@Directive({ selector: '[appLoopB]' })
export class LoopB {
  constructor() {
    inject(LoopA);
  }
}

@Component({
  selector: 'x-siblings',
  imports: [ValueDir, ReaderDir],
  template: `
    <div id="outer" appReader #o="reader" appValue="outer">
      <span id="before" appReader #b="reader" [appValue]="v()"></span>
      <span id="after" appValue="static" appReader #a="reader"></span>
    </div>
    <p id="out">
      {{ b.source.value() }}|{{ a.source.value() }}|{{ b.outer === o }}|{{ o.outer === null }}
    </p>
  `,
})
export class SiblingsComponent {
  v = signal('bound');
}

@Component({
  selector: 'x-loop',
  imports: [LoopA, LoopB],
  template: `<i appLoopA appLoopB></i>`,
})
export class LoopComponent {}

/** Injects ValueDir from its element or an ancestor element. */
@Directive({ selector: '[appProbe]', exportAs: 'probe' })
export class ProbeDir {
  readonly found = inject(ValueDir, { optional: true })?.value ?? null;
}

@Component({
  selector: 'x-block-injectors',
  imports: [ValueDir, ProbeDir],
  template: `
    <div appValue="ancestor">
      @if (show()) {
        <b appProbe #p="probe" id="in-if">{{ p.found?.() }}</b>
      }
      @for (i of [1]; track i) {
        <i appProbe #q="probe" id="in-for">{{ q.found?.() }}</i>
      }
    </div>
  `,
})
export class BlockInjectorsComponent {
  show = signal(true);
}

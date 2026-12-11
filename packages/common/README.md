# @lipi-js/common

Built-in directives and pipes. Import what a template uses:

```ts
import { NgIf, NgFor, DatePipe, CurrencyPipe } from '@lipi-js/common';

@Component({ selector: 'app-orders', imports: [NgIf, NgFor, DatePipe, CurrencyPipe], templateUrl: './orders.html' })
export class OrdersComponent { … }
```

| Directive                                     | Selector             | Notes                                                                                                         |
| --------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------- |
| `NgIf`                                        | `[ngIf]`             | `*ngIf="cond; else other"`, `*ngIf="user() as u"`, `then`/`else` templates                                    |
| `NgFor`                                       | `[ngFor][ngForOf]`   | `*ngFor="let x of xs; let i = index; trackBy: fn"`; context: `index`, `count`, `first`, `last`, `even`, `odd` |
| `NgClass`                                     | `[ngClass]`          | string, array, Set or `{ 'a b': cond }`                                                                       |
| `NgStyle`                                     | `[ngStyle]`          | `{ 'width.px': w, color: c }`                                                                                 |
| `NgSwitch`, `NgSwitchCase`, `NgSwitchDefault` | `[ngSwitch]` …       | Cases inject the enclosing `NgSwitch`                                                                         |
| `NgTemplateOutlet`                            | `[ngTemplateOutlet]` | `*ngTemplateOutlet="tpl; context: ctx"`                                                                       |

| Pipe                                              | Name                                  | Pure | Example                                                                         |
| ------------------------------------------------- | ------------------------------------- | ---- | ------------------------------------------------------------------------------- |
| `UpperCasePipe`, `LowerCasePipe`, `TitleCasePipe` | `uppercase`, `lowercase`, `titlecase` | yes  | `{{ name \| titlecase }}`                                                       |
| `JsonPipe`                                        | `json`                                | no   | `{{ data \| json }}`                                                            |
| `SlicePipe`                                       | `slice`                               | no   | `{{ items \| slice:0:3 }}`                                                      |
| `KeyValuePipe`                                    | `keyvalue`                            | no   | `{{ obj \| keyvalue }}`, sorted by key                                          |
| `DecimalPipe`                                     | `number`                              | yes  | `{{ 3.14159 \| number:'1.0-2' }}` → `3.14`                                      |
| `PercentPipe`                                     | `percent`                             | yes  | `{{ 0.256 \| percent:'1.1-1' }}` → `25.6%`                                      |
| `CurrencyPipe`                                    | `currency`                            | yes  | `{{ 9.5 \| currency:'EUR' }}` → `€9.50`                                         |
| `DatePipe`                                        | `date`                                | yes  | `{{ when \| date:'yyyy-MM-dd HH:mm':'UTC' }}`, presets `short`, `mediumDate`, … |

Formatting uses `Intl` with `LOCALE_ID` (default `'en-US'`). Provide a
different one with `{ provide: LOCALE_ID, useValue: 'de-DE' }`, or pass a
locale argument. Empty values (`null`, `undefined`, `''`) format to `null`.

@if, @for and @switch blocks are faster than `NgIf`, `NgFor` and `NgSwitch`,
which exist for familiarity and template-driven patterns. `NgFor` reorders by
moving views one at a time, without the keyed longest-subsequence
optimization of `@for`.

The compiler finds these classes through [lipi-metadata.json](lipi-metadata.json),
generated from the sources. A test keeps it in sync.

| Code        | Meaning                                                        |
| ----------- | -------------------------------------------------------------- |
| `LIPI-P101` | Invalid `digitsInfo` (expected `{minInt}.{minFrac}-{maxFrac}`) |
| `LIPI-P102` | Value is not a number                                          |
| `LIPI-P103` | Value is not a valid date                                      |

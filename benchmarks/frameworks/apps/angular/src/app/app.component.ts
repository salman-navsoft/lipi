// Adapted from js-framework-benchmark, frameworks/keyed/angular-cf-signals-nozone
// (Apache-2.0, see ../../../LICENSE-js-framework-benchmark.txt).
// Changes: shared seeded row data and markup (see benchmarks/frameworks/README.md);
// the state logic is unchanged.
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { buildData, type RowData } from '../../../../shared/data';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="container">
      <div class="jumbotron">
        <h1>Angular</h1>
        <button type="button" class="btn" id="run" (click)="run()">Create 1,000 rows</button>
        <button type="button" class="btn" id="runlots" (click)="runLots()">
          Create 10,000 rows
        </button>
        <button type="button" class="btn" id="add" (click)="add()">Append 1,000 rows</button>
        <button type="button" class="btn" id="update" (click)="update()">
          Update every 10th row
        </button>
        <button type="button" class="btn" id="clear" (click)="clear()">Clear</button>
        <button type="button" class="btn" id="swaprows" (click)="swapRows()">Swap rows</button>
      </div>
      <table class="table table-hover table-striped test-data">
        <tbody>
          @for (item of data(); track item.id) {
            <tr [class.danger]="item.id === selected()">
              <td class="col-md-1">{{ item.id }}</td>
              <td class="col-md-4">
                <a (click)="selected.set(item.id)">{{ item.label }}</a>
              </td>
              <td class="col-md-1">
                <a (click)="delete(item.id)"><span class="remove" aria-hidden="true"></span></a>
              </td>
              <td class="col-md-6"></td>
            </tr>
          }
        </tbody>
      </table>
      <span class="preloadicon remove" aria-hidden="true"></span>
    </div>
  `,
})
export class AppComponent {
  data = signal<RowData[]>([]);
  selected = signal<number | undefined | null>(undefined);

  run() {
    this.data.set(buildData(1000));
    this.selected.set(null);
  }

  runLots() {
    this.data.set(buildData(10000));
    this.selected.set(null);
  }

  add() {
    this.data.update((data) => [...data, ...buildData(1000)]);
  }

  update() {
    this.data.update((data) => {
      for (let i = 0; i < data.length; i += 10) {
        const item = data[i]!;
        data[i] = { ...item, label: item.label + ' !!!' };
      }
      return data;
    });
  }

  clear() {
    this.data.set([]);
    this.selected.set(null);
  }

  swapRows() {
    const tmp = this.data();
    if (tmp.length > 998) {
      const a = tmp[1]!;
      tmp[1] = tmp[998]!;
      tmp[998] = a;
      this.data.set(tmp);
    }
  }

  delete(id: number) {
    this.data.update((d) => {
      const idx = d.findIndex((d) => d.id === id);
      return [...d.slice(0, idx), ...d.slice(idx + 1)];
    });
  }
}

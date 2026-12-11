import { Component, signal, type WritableSignal } from '@lipi-js/core';
import { buildData, SWAP_A, SWAP_B, UPDATE_SUFFIX } from '../../../shared/data.js';

interface Row {
  readonly id: number;
  readonly label: WritableSignal<string>;
}

function toRows(count: number): Row[] {
  return buildData(count).map((data) => ({ id: data.id, label: signal(data.label) }));
}

@Component({
  selector: 'app-bench',
  template: `
    <div class="container">
      <div class="jumbotron">
        <h1>LIPI</h1>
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
          @for (row of rows(); track row.id) {
            <tr [class.danger]="selected() === row.id">
              <td class="col-md-1">{{ row.id }}</td>
              <td class="col-md-4">
                <a (click)="select(row.id)">{{ row.label() }}</a>
              </td>
              <td class="col-md-1">
                <a (click)="remove(row.id)"><span class="remove" aria-hidden="true"></span></a>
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
export class BenchComponent {
  readonly rows = signal<Row[]>([]);
  readonly selected = signal(0);

  run(): void {
    this.rows.set(toRows(1000));
  }

  runLots(): void {
    this.rows.set(toRows(10_000));
  }

  add(): void {
    this.rows.update((rows) => rows.concat(toRows(1000)));
  }

  update(): void {
    const rows = this.rows();
    for (let i = 0; i < rows.length; i += 10) {
      rows[i]?.label.update((label) => label + UPDATE_SUFFIX);
    }
  }

  clear(): void {
    this.rows.set([]);
  }

  swapRows(): void {
    const rows = this.rows();
    const a = rows[SWAP_A];
    const b = rows[SWAP_B];
    if (a === undefined || b === undefined) return;
    const next = rows.slice();
    next[SWAP_A] = b;
    next[SWAP_B] = a;
    this.rows.set(next);
  }

  select(id: number): void {
    this.selected.set(id);
  }

  remove(id: number): void {
    this.rows.update((rows) => rows.filter((row) => row.id !== id));
  }
}

import '../../../shared/bench.css';
import { buildData, SWAP_A, SWAP_B, UPDATE_SUFFIX } from '../../../shared/data.js';

/**
 * Hand-written DOM code without a framework: the baseline the frameworks
 * are compared against. Rows are cloned from a template and one delegated
 * click listener on <tbody> handles select and remove.
 */

interface Row {
  readonly id: number;
  label: string;
  readonly tr: HTMLTableRowElement;
  readonly labelText: Text;
}

const BUTTONS: readonly (readonly [id: string, text: string])[] = [
  ['run', 'Create 1,000 rows'],
  ['runlots', 'Create 10,000 rows'],
  ['add', 'Append 1,000 rows'],
  ['update', 'Update every 10th row'],
  ['clear', 'Clear'],
  ['swaprows', 'Swap rows'],
];

const main = document.getElementById('main');
if (main === null) throw new Error('#main is missing');

const container = document.createElement('div');
container.className = 'container';
const jumbotron = document.createElement('div');
jumbotron.className = 'jumbotron';
const heading = document.createElement('h1');
heading.textContent = 'Vanilla JS';
jumbotron.append(heading);
for (const [id, text] of BUTTONS) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn';
  button.id = id;
  button.textContent = text;
  jumbotron.append(button);
}
const table = document.createElement('table');
table.className = 'table table-hover table-striped test-data';
const tbody = document.createElement('tbody');
table.append(tbody);
const preload = document.createElement('span');
preload.className = 'preloadicon remove';
preload.setAttribute('aria-hidden', 'true');
container.append(jumbotron, table, preload);
main.append(container);

const rowTemplate = document.createElement('template');
rowTemplate.innerHTML =
  '<tr><td class="col-md-1"> </td><td class="col-md-4"><a> </a></td>' +
  '<td class="col-md-1"><a><span class="remove" aria-hidden="true"></span></a></td>' +
  '<td class="col-md-6"></td></tr>';
const templateRow = rowTemplate.content.firstChild as HTMLTableRowElement;

let rows: Row[] = [];
let selected: Row | null = null;
const rowsByTr = new WeakMap<Element, Row>();

function createRow(id: number, label: string): Row {
  const tr = templateRow.cloneNode(true) as HTMLTableRowElement;
  const idCell = tr.firstChild as HTMLTableCellElement;
  (idCell.firstChild as Text).data = String(id);
  const labelText = (idCell.nextSibling as HTMLTableCellElement).firstChild?.firstChild as Text;
  labelText.data = label;
  const row: Row = { id, label, tr, labelText };
  rowsByTr.set(tr, row);
  return row;
}

function appendRows(count: number): void {
  const fragment = document.createDocumentFragment();
  for (const data of buildData(count)) {
    const row = createRow(data.id, data.label);
    rows.push(row);
    fragment.append(row.tr);
  }
  tbody.append(fragment);
}

function clear(): void {
  rows = [];
  selected = null;
  tbody.textContent = '';
}

const actions: Record<string, () => void> = {
  run() {
    clear();
    appendRows(1000);
  },
  runlots() {
    clear();
    appendRows(10_000);
  },
  add() {
    appendRows(1000);
  },
  update() {
    for (let i = 0; i < rows.length; i += 10) {
      const row = rows[i];
      if (row === undefined) continue;
      row.label += UPDATE_SUFFIX;
      row.labelText.data = row.label;
    }
  },
  clear,
  swaprows() {
    const a = rows[SWAP_A];
    const b = rows[SWAP_B];
    if (a === undefined || b === undefined) return;
    const afterB = b.tr.nextSibling;
    tbody.insertBefore(b.tr, a.tr);
    tbody.insertBefore(a.tr, afterB);
    rows[SWAP_A] = b;
    rows[SWAP_B] = a;
  },
};

jumbotron.addEventListener('click', (event) => {
  const target = event.target;
  if (target instanceof HTMLButtonElement) actions[target.id]?.();
});

tbody.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const link = target.closest('a');
  const tr = link?.closest('tr');
  const row = tr ? rowsByTr.get(tr) : undefined;
  if (link == null || row === undefined) return;
  if (link.parentElement?.classList.contains('col-md-4') === true) {
    selected?.tr.classList.remove('danger');
    row.tr.classList.add('danger');
    selected = row;
  } else {
    const index = rows.indexOf(row);
    rows.splice(index, 1);
    row.tr.remove();
    if (selected === row) selected = null;
  }
});

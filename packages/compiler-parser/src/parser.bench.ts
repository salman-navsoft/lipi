/**
 * Template parse-time benchmarks. Run with `pnpm bench`; these measure the
 * built parser only (no comparison with other frameworks).
 */
import { test } from 'vitest';
// Imported by package name so the bench config resolves it to the built output.
import { parseTemplate } from '@lipi-js/compiler-parser';

/** ~100 lines: the "typical template" of the ARCHITECTURE §11 budget. */
function typicalTemplate(): string {
  const lines: string[] = [
    '<section class="page">',
    '  <header>',
    '    <h1>{{ title }}</h1>',
    '  </header>',
  ];
  for (let i = 0; i < 12; i++) {
    lines.push(
      `  <div class="row" [class.active]="active() === ${i}">`,
      `    <label for="f${i}">Field ${i}</label>`,
      `    <input id="f${i}" [value]="form.f${i}()" (input)="update(${i}, $event)">`,
      `    @if (errors().f${i}; as err) {`,
      `      <p class="error">{{ err | translate }}</p>`,
      '    }',
      '  </div>',
    );
  }
  lines.push(
    '  @for (item of items(); track item.id; let i = $index) {',
    '    <app-item [item]="item" [index]="i" (remove)="remove(item.id)" />',
    '  } @empty {',
    '    <p>No items</p>',
    '  }',
    '</section>',
  );
  return lines.join('\n');
}

function largeTemplate(rows: number): string {
  let out = '<table><tbody>';
  for (let i = 0; i < rows; i++) {
    out += `<tr [class.danger]="selected() === ${i}"><td class="col-md-1">{{ rows()[${i}].id }}</td>`;
    out += `<td class="col-md-4"><a (click)="select(${i})">{{ rows()[${i}].label | uppercase }}</a></td>`;
    out += `<td>@if (rows()[${i}].done) {<span>&check;</span>} @else {<span>&nbsp;</span>}</td></tr>\n`;
  }
  return out + '</tbody></table>';
}

const typical = typicalTemplate();
const large = largeTemplate(1000);

test('parseTemplate', async ({ bench }) => {
  if (
    parseTemplate(typical).diagnostics.length > 0 ||
    parseTemplate(large).diagnostics.length > 0
  ) {
    throw new Error('benchmark templates must be valid');
  }
  await bench.compare(
    bench(`typical template (${typical.split('\n').length} lines, ${typical.length} chars)`, () => {
      parseTemplate(typical);
    }),
    bench(`large template (1,000 rows, ${Math.round(large.length / 1024)} KiB)`, () => {
      parseTemplate(large);
    }),
  );
});

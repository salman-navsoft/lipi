// Adapted from js-framework-benchmark, frameworks/keyed/solid-next
// (Apache-2.0, see ../../LICENSE-js-framework-benchmark.txt).
// Changes: shared seeded row data and markup (see benchmarks/frameworks/README.md);
// the state logic is unchanged.
import '../../../shared/bench.css';
import { createSignal, createStore } from 'solid-js';
import { render } from '@solidjs/web';
import { buildData as sharedData } from '../../../shared/data.ts';

const buildData = (count) => {
  const rows = sharedData(count);
  let data = new Array(count);
  for (let i = 0; i < count; i++) {
    const [label, setLabel] = createSignal(rows[i].label);
    data[i] = { id: rows[i].id, label, setLabel };
  }
  return data;
};

const Button = ([id, text, fn]) => (
  <button prop:id={id} class="btn" type="button" onClick={fn}>
    {text}
  </button>
);

render(() => {
  const [data, setData] = createSignal([]);
  const [selected, setSelected] = createStore({ selected: null });
  const run = () => setData(buildData(1_000));
  const runLots = () => setData(buildData(10_000));
  const add = () => setData((d) => [...d, ...buildData(1_000)]);
  const update = () => {
    for (let i = 0, d = data(), len = d.length; i < len; i += 10) d[i].setLabel((l) => l + ' !!!');
  };
  const clear = () => setData([]);
  const swapRows = () => {
    const list = data().slice();
    if (list.length > 998) {
      let item = list[1];
      list[1] = list[998];
      list[998] = item;
      setData(list);
    }
  };
  const setSelectedId = (id) =>
    setSelected((s) => {
      const prev = s.selected;
      if (prev != null && id !== prev) delete s[prev];
      s[id] = true;
      s.selected = id;
    });

  return (
    <div class="container">
      <div class="jumbotron">
        <h1>Solid</h1>
        <Button {...['run', 'Create 1,000 rows', run]} />
        <Button {...['runlots', 'Create 10,000 rows', runLots]} />
        <Button {...['add', 'Append 1,000 rows', add]} />
        <Button {...['update', 'Update every 10th row', update]} />
        <Button {...['clear', 'Clear', clear]} />
        <Button {...['swaprows', 'Swap rows', swapRows]} />
      </div>
      <table class="table table-hover table-striped test-data">
        <tbody>
          <For each={data()}>
            {(row) => {
              const { id: rowId, label } = row;
              return (
                <tr class={selected[rowId] ? 'danger' : ''}>
                  <td class="col-md-1" textContent={rowId} />
                  <td class="col-md-4">
                    <a onClick={() => setSelectedId(rowId)} textContent={label()} />
                  </td>
                  <td class="col-md-1">
                    <a
                      onClick={() =>
                        setData((d) =>
                          d.toSpliced(
                            d.findIndex((d) => d.id === rowId),
                            1,
                          ),
                        )
                      }
                    >
                      <span class="remove" aria-hidden="true" />
                    </a>
                  </td>
                  <td class="col-md-6" />
                </tr>
              );
            }}
          </For>
        </tbody>
      </table>
      <span class="preloadicon remove" aria-hidden="true" />
    </div>
  );
}, document.getElementById('main'));

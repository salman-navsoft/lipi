<!--
  Adapted from js-framework-benchmark, frameworks/keyed/svelte
  (Apache-2.0, see ../../LICENSE-js-framework-benchmark.txt).
  Changes: shared seeded row data and markup (see benchmarks/frameworks/README.md);
  the state logic is unchanged.
-->
<script>
	import { buildData as sharedData } from '../../../shared/data.ts';

	let data = $state.raw([]);
	let selected = $state.raw();

	const add = () => (data = [...data, ...buildData(1000)]),
		clear = () => {
			data = [];
		},
		partialUpdate = () => {
			for (let i = 0; i < data.length; i += 10) {
				const row = data[i];
				row.label = row.label + ' !!!';
			}
		},
		remove = (row) => {
			const clone = data.slice();
			clone.splice(clone.indexOf(row), 1);
			data = clone;
		},
		run = () => {
			data = buildData(1000);
		},
		runLots = () => {
			data = buildData(10000);
		},
		swapRows = () => {
			if (data.length > 998) {
				const clone = data.slice();
				const tmp = clone[1];
				clone[1] = clone[998];
				clone[998] = tmp;
				data = clone;
			}
		};

	class Item {
		id;
		label = $state.raw('');
		constructor(row) {
			this.id = row.id;
			this.label = row.label;
		}
	}

	function buildData(count = 1000) {
		const rows = sharedData(count);
		const data = new Array(count);
		for (let i = 0; i < count; i++) {
			data[i] = new Item(rows[i]);
		}
		return data;
	}
</script>

<div class="container">
	<div class="jumbotron">
		<h1>Svelte</h1>
		<button type="button" class="btn" id="run" onclick={run}>Create 1,000 rows</button>
		<button type="button" class="btn" id="runlots" onclick={runLots}>Create 10,000 rows</button>
		<button type="button" class="btn" id="add" onclick={add}>Append 1,000 rows</button>
		<button type="button" class="btn" id="update" onclick={partialUpdate}>Update every 10th row</button>
		<button type="button" class="btn" id="clear" onclick={clear}>Clear</button>
		<button type="button" class="btn" id="swaprows" onclick={swapRows}>Swap rows</button>
	</div>
	<table class="table table-hover table-striped test-data">
		<tbody>
			{#each data as row (row)}
				<tr class={selected === row.id ? 'danger' : ''}
					><td class="col-md-1">{row.id}</td><td class="col-md-4"
						><a
							onclick={() => {
								selected = row.id;
							}}>{row.label}</a
						></td
					><td class="col-md-1"
						><a onclick={() => remove(row)}><span class="remove" aria-hidden="true"></span></a
						></td
					><td class="col-md-6"></td></tr
				>
			{/each}
		</tbody>
	</table>
	<span class="preloadicon remove" aria-hidden="true"></span>
</div>

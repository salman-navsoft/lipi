// Adapted from js-framework-benchmark, frameworks/keyed/svelte
// (Apache-2.0, see ../../LICENSE-js-framework-benchmark.txt).
import '../../../shared/bench.css';
import { mount } from 'svelte';
import Main from './Main.svelte';

mount(Main, { target: document.querySelector('#main') });

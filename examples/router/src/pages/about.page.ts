import { Component } from '@lipi-js/core';

// Lets tests observe when this chunk is evaluated.
(globalThis as { __lipiAboutLoaded?: boolean }).__lipiAboutLoaded = true;

/** Lazily loaded (`loadComponent`), via its default export. */
@Component({
  selector: 'app-about',
  template: `<h1>About</h1>
    <p class="lazy">This page was loaded on demand.</p>`,
})
export default class AboutPage {}

import { Component } from '@lipi-js/core';

/** Loaded with loadComponent; counts module evaluations. */
export const evaluated = { count: 0 };
evaluated.count++;

@Component({ selector: 'app-lazy', template: '<p class="lazy">Lazy page</p>' })
export class LazyPage {}

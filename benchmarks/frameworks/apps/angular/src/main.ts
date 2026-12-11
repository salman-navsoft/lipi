// Adapted from js-framework-benchmark, frameworks/keyed/angular-cf-signals-nozone
// (Apache-2.0, see ../../LICENSE-js-framework-benchmark.txt).
import { provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from './app/app.component';

void bootstrapApplication(AppComponent, {
  providers: [provideZonelessChangeDetection()],
});

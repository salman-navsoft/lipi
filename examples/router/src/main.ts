import { bootstrapApplication } from '@lipi-js/platform-browser';
import { AppComponent } from './app.component.js';
import { appProviders } from './app.config.js';

bootstrapApplication(AppComponent, { providers: appProviders() });

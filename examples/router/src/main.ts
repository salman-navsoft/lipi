import { bootstrapApplication } from '@lipijs/platform-browser';
import { AppComponent } from './app.component.js';
import { appProviders } from './app.config.js';

bootstrapApplication(AppComponent, { providers: appProviders() });

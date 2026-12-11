import { provideClientHydration } from '@lipijs/hydration';
import { bootstrapApplication } from '@lipijs/platform-browser';
import { appProviders } from './app.config.js';
import { AppComponent } from './app.component.js';

bootstrapApplication(AppComponent, { providers: [...appProviders(), provideClientHydration()] });

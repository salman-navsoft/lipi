import { provideClientHydration } from '@lipi-js/hydration';
import { bootstrapApplication } from '@lipi-js/platform-browser';
import { appProviders } from './app.config.js';
import { AppComponent } from './app.component.js';

bootstrapApplication(AppComponent, { providers: [...appProviders(), provideClientHydration()] });

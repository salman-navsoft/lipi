import { provideClientHydration } from '@lipi/hydration';
import { bootstrapApplication } from '@lipi/platform-browser';
import { appProviders } from './app.config.js';
import { AppComponent } from './app.component.js';

bootstrapApplication(AppComponent, { providers: [...appProviders(), provideClientHydration()] });

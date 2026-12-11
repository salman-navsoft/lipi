import { bootstrapApplication } from '@lipi-js/platform-browser';
import { appProviders } from './app.config.js';
import { NotesComponent } from './notes.component.js';

bootstrapApplication(NotesComponent, { providers: appProviders() });

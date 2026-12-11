import { bootstrapApplication } from '@lipi/platform-browser';
import { appProviders } from './app.config.js';
import { NotesComponent } from './notes.component.js';

bootstrapApplication(NotesComponent, { providers: appProviders() });

import { renderApplication } from '@lipi-js/platform-server';
import { appProviders } from './app.config.js';
import { AppComponent } from './app.component.js';

/** Renders one page: `url` is absolute (its origin resolves relative API URLs). */
export function render(url: string, document: string) {
  return renderApplication(AppComponent, { url, document, providers: appProviders() });
}

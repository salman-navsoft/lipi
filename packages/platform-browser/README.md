# @lipi-js/platform-browser

Starts LIPI applications in the browser.

```ts
import { bootstrapApplication } from '@lipi-js/platform-browser';
import { AppComponent } from './app.component';

const app = bootstrapApplication(AppComponent); // renders into <app-root>
// bootstrapApplication(AppComponent, { target: '#app', inputs: { … } });
app.destroy(); // tears down every component, effect and listener
```

The root component renders into the first element that matches its selector
(or into `target`), replacing that element's existing content, such as a
"Loading…" message.

| Code        | Meaning                                                       |
| ----------- | ------------------------------------------------------------- |
| `LIPI-P001` | The root component has no selector and no `target` was given. |
| `LIPI-P002` | No element matches the selector/target.                       |

`bootstrapApplication(Component, { providers, target })` takes the
application's root providers; `DomSanitizer` and the other services are in
`@lipi-js/core`.

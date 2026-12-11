import * as reactivity from '@lipi-js/reactivity';
import { describe, expect, it } from 'vitest';
import * as core from './index.js';
import * as internal from './internal.js';

describe('@lipi-js/core public API', () => {
  it('exports exactly the documented runtime values', () => {
    expect(Object.keys(core).sort()).toEqual(
      [
        'Component',
        'DestroyRef',
        'Directive',
        'DomSanitizer',
        'sanitizeHtml',
        'ElementRef',
        'EmbeddedViewRef',
        'PLATFORM',
        'PendingTasks',
        'REQUEST_URL',
        'RESPONSE_INIT',
        'TransferState',
        'makeStateKey',
        'Injectable',
        'InjectionToken',
        'Injector',
        'Pipe',
        'TemplateRef',
        'VERSION',
        'ViewContainerRef',
        'ViewEncapsulation',
        'batch',
        'computed',
        'createEnvironmentInjector',
        'effect',
        'forwardRef',
        'inject',
        'input',
        'isComponent',
        'isSignal',
        'markForCheck',
        'model',
        'output',
        'resource',
        'runInInjectionContext',
        'signal',
        'untracked',
      ].sort(),
    );
  });

  it('re-exports the reactivity primitives without wrapping them', () => {
    expect(core.signal).toBe(reactivity.signal);
    expect(core.computed).toBe(reactivity.computed);
    expect(core.effect).toBe(reactivity.effect);
    expect(core.batch).toBe(reactivity.batch);
    expect(core.untracked).toBe(reactivity.untracked);
    expect(core.resource).toBe(reactivity.resource);
    expect(core.isSignal).toBe(reactivity.isSignal);
  });

  it('keeps framework integration APIs out of the public entry', () => {
    for (const name of Object.keys(internal)) {
      expect(core, `'${name}' should only be in @lipi-js/core/internal`).not.toHaveProperty(name);
    }
  });
});

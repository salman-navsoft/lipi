/**
 * Files for `lipi generate <kind> <name>`.
 */
import { camelCase, kebab, pascal } from '../names.js';

export const SCHEMATICS = [
  'component',
  'directive',
  'pipe',
  'service',
  'guard',
  'interceptor',
  'resolver',
] as const;
export type Schematic = (typeof SCHEMATICS)[number];

/** Short aliases, as in Angular (`lipi g c user-card`). */
export const SCHEMATIC_ALIASES: Readonly<Record<string, Schematic>> = {
  c: 'component',
  d: 'directive',
  p: 'pipe',
  s: 'service',
  g: 'guard',
  i: 'interceptor',
  r: 'resolver',
};

export interface SchematicOptions {
  readonly name: string;
  readonly prefix: string;
  readonly inlineTemplate: boolean;
  readonly skipTests: boolean;
}

/** File name (relative to the target directory) → content. */
export function schematicFiles(kind: Schematic, o: SchematicOptions): Record<string, string> {
  const file = kebab(o.name);
  const Name = pascal(o.name);
  const files: Record<string, string> = {};
  const spec = (name: string, content: string): void => {
    if (!o.skipTests) files[name] = content;
  };

  switch (kind) {
    case 'component': {
      const selector = `${o.prefix}-${file}`;
      const cls = `${Name}Component`;
      files[`${file}.component.ts`] = o.inlineTemplate
        ? `import { Component } from '@lipi-js/core';

@Component({
  selector: '${selector}',
  template: \`<p>${file} works!</p>\`,
  styles: [':host { display: block; }'],
})
export class ${cls} {}
`
        : `import { Component } from '@lipi-js/core';

@Component({
  selector: '${selector}',
  templateUrl: './${file}.component.html',
  styleUrl: './${file}.component.css',
})
export class ${cls} {}
`;
      if (!o.inlineTemplate) {
        files[`${file}.component.html`] = `<p>${file} works!</p>\n`;
        files[`${file}.component.css`] = `:host {\n  display: block;\n}\n`;
      }
      spec(
        `${file}.component.spec.ts`,
        `import { afterEach, expect, it } from 'vitest';
import { createComponent, type ComponentRef } from '@lipi-js/runtime';
import { ${cls} } from './${file}.component.js';

let ref: ComponentRef<${cls}> | undefined;
afterEach(() => ref?.destroy());

it('renders', () => {
  ref = createComponent(${cls});
  expect(ref.hostElement.tagName.toLowerCase()).toBe('${selector}');
  expect(ref.hostElement.textContent).toContain('${file} works!');
});
`,
      );
      break;
    }
    case 'directive': {
      const attr = `${o.prefix}${Name}`;
      const cls = `${Name}Directive`;
      files[`${file}.directive.ts`] =
        `import { Directive, ElementRef, inject } from '@lipi-js/core';

@Directive({ selector: '[${attr}]' })
export class ${cls} {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
}
`;
      spec(
        `${file}.directive.spec.ts`,
        `import { expect, it } from 'vitest';
import { ${cls} } from './${file}.directive.js';

it('is a directive class', () => {
  expect(typeof ${cls}).toBe('function');
});
`,
      );
      break;
    }
    case 'pipe': {
      const cls = `${Name}Pipe`;
      files[`${file}.pipe.ts`] = `import { Pipe, type PipeTransform } from '@lipi-js/core';

@Pipe({ name: '${camelCase(o.name)}' })
export class ${cls} implements PipeTransform {
  transform(value: unknown): unknown {
    return value;
  }
}
`;
      spec(
        `${file}.pipe.spec.ts`,
        `import { expect, it } from 'vitest';
import { ${cls} } from './${file}.pipe.js';

it('transforms values', () => {
  expect(new ${cls}().transform('x')).toBe('x');
});
`,
      );
      break;
    }
    case 'service': {
      const cls = `${Name}Service`;
      files[`${file}.service.ts`] = `import { Injectable } from '@lipi-js/core';

@Injectable({ providedIn: 'root' })
export class ${cls} {}
`;
      spec(
        `${file}.service.spec.ts`,
        `import { expect, it } from 'vitest';
import { createEnvironmentInjector } from '@lipi-js/core';
import { ${cls} } from './${file}.service.js';

it('is provided in the root injector', () => {
  const injector = createEnvironmentInjector([], null, { isRoot: true });
  expect(injector.get(${cls})).toBeInstanceOf(${cls});
  injector.destroy();
});
`,
      );
      break;
    }
    case 'guard': {
      const fn = `${camelCase(o.name)}Guard`;
      files[`${file}.guard.ts`] = `import type { CanActivateFn } from '@lipi-js/router';

/**
 * Return true to allow, false to cancel, or a UrlTree to redirect.
 * Parameters: (route: ActivatedRouteSnapshot, state: RouterStateSnapshot).
 */
export const ${fn}: CanActivateFn = () => true;
`;
      spec(
        `${file}.guard.spec.ts`,
        `import { expect, it } from 'vitest';
import type { ActivatedRouteSnapshot, RouterStateSnapshot } from '@lipi-js/router';
import { ${fn} } from './${file}.guard.js';

it('allows navigation', () => {
  expect(${fn}({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)).toBe(true);
});
`,
      );
      break;
    }
    case 'interceptor': {
      const fn = `${camelCase(o.name)}Interceptor`;
      files[`${file}.interceptor.ts`] = `import type { HttpInterceptorFn } from '@lipi-js/http';

export const ${fn}: HttpInterceptorFn = (req, next) => next(req);
`;
      spec(
        `${file}.interceptor.spec.ts`,
        `import { expect, it } from 'vitest';
import { HttpRequest, HttpResponse } from '@lipi-js/http';
import { ${fn} } from './${file}.interceptor.js';

it('passes requests on', async () => {
  const response = new HttpResponse({ status: 200, url: '/x', body: 'ok' });
  const result = await ${fn}(new HttpRequest('GET', '/x'), () => Promise.resolve(response));
  expect(result).toBe(response);
});
`,
      );
      break;
    }
    case 'resolver': {
      const fn = `${camelCase(o.name)}Resolver`;
      files[`${file}.resolver.ts`] = `import type { ResolveFn } from '@lipi-js/router';

export const ${fn}: ResolveFn<boolean> = () => true;
`;
      spec(
        `${file}.resolver.spec.ts`,
        `import { expect, it } from 'vitest';
import type { ActivatedRouteSnapshot, RouterStateSnapshot } from '@lipi-js/router';
import { ${fn} } from './${file}.resolver.js';

it('resolves a value', () => {
  expect(${fn}({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)).toBe(true);
});
`,
      );
      break;
    }
  }
  return files;
}

/** The package a schematic's code imports, beyond @lipi-js/core. */
export const SCHEMATIC_PACKAGES: Partial<Record<Schematic, string>> = {
  guard: '@lipi-js/router',
  resolver: '@lipi-js/router',
  interceptor: '@lipi-js/http',
  component: '@lipi-js/runtime',
};

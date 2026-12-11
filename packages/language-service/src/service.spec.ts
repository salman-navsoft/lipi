import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LanguageService } from './service.js';

const PACKAGES = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const COMPONENT = `import { Component, signal } from '@lipi-js/core';

@Component({ selector: 'app-root', templateUrl: './app.component.html' })
export class AppComponent {
  /** The page title. */
  title = 'Hello';
  user: { name: string } | null = null;
  readonly users = signal([{ id: 1, name: 'Ada' }]);
}

@Component({ selector: 'app-inline', template: '<p>{{ count.toFixed(1) }} {{ cont }}</p>' })
export class InlineComponent {
  count = 1;
}
`;

const TEMPLATE = `<h1>{{ title }}</h1>
@for (u of users(); track u.id) { <li>{{ u.name }}</li> }
@let shout = title.toUpperCase();
<p>{{ shout }} {{ user?.name }}</p>
`;

let dir: string;
let html: string;
let ts: string;

/** Offset of the `nth` occurrence of `needle` in `text`, plus `delta`. */
function at(text: string, needle: string, delta = 0, nth = 1): number {
  let index = -1;
  for (let i = 0; i < nth; i++) {
    index = text.indexOf(needle, index + 1);
    if (index === -1) throw new Error(`'${needle}' not found`);
  }
  return index + delta;
}

function service(): LanguageService {
  return new LanguageService({ project: join(dir, 'tsconfig.json') });
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'lipi-language-service-'));
  mkdirSync(join(dir, 'src'));
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        lib: ['ES2022', 'DOM'],
        strict: true,
        skipLibCheck: true,
        types: [],
        customConditions: ['@lipi-js/source'],
        paths: { '@lipi-js/core': [join(PACKAGES, 'core/src/index.ts')] },
      },
      include: ['src'],
    }),
  );
  ts = join(dir, 'src/app.component.ts');
  html = join(dir, 'src/app.component.html');
  writeFileSync(ts, COMPONENT);
  writeFileSync(html, TEMPLATE);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('LanguageService', () => {
  it('knows which files belong to the project, templates included', () => {
    const s = service();
    expect(s.owns(ts)).toBe(true);
    expect(s.owns(html)).toBe(true);
    expect(s.owns(join(dir, 'other.html'))).toBe(false);
  });

  it('reports template errors from the editor text, at offsets in the template file', () => {
    const s = service();
    expect(s.diagnostics(html)).toEqual([]);
    const edited = TEMPLATE.replace('{{ title }}', '{{ titel }}').replace(
      '</p>',
      '{{ 1 | nope }}</p>',
    );
    s.setDocument(html, edited);
    const found = s.diagnostics(html).map((d) => [d.code, edited.slice(d.start, d.end), d.message]);
    expect(found).toEqual([
      [
        'LIPI-2030',
        'titel',
        "Property 'titel' does not exist on type 'AppComponent'. Did you mean 'title'? (TS2551)",
      ],
      ['LIPI-2010', 'nope', "Unknown pipe 'nope'."],
    ]);
    s.setDocument(html, null);
    expect(s.diagnostics(html)).toEqual([]);
  });

  it('reports errors of inline templates in the TypeScript file', () => {
    const found = service()
      .diagnostics(ts)
      .map((d) => [COMPONENT.slice(d.start, d.end), d.message]);
    expect(found).toEqual([
      [
        'cont',
        "Property 'cont' does not exist on type 'InlineComponent'. Did you mean 'count'? (TS2551)",
      ],
    ]);
  });

  it('describes the expression under the cursor, with template names', () => {
    const s = service();
    const title = s.hover(html, at(TEMPLATE, 'title', 2));
    expect(title).toEqual({
      text: '(property) AppComponent.title: string',
      documentation: 'The page title.',
      start: at(TEMPLATE, 'title'),
      end: at(TEMPLATE, 'title', 5),
    });
    expect(s.hover(html, at(TEMPLATE, 'u.name', 0))?.text).toBe(
      'const u: {\n    id: number;\n    name: string;\n}',
    );
    expect(s.hover(html, at(TEMPLATE, 'shout', 1, 2))?.text).toBe('const shout: string');
    expect(s.hover(html, at(TEMPLATE, '<h1>', 1))).toBeNull();
    expect(s.hover(ts, at(COMPONENT, 'toFixed', 1))?.text).toBe(
      '(method) Number.toFixed(fractionDigits?: number): string',
    );
  });

  it('goes to class members and to template declarations', () => {
    const s = service();
    expect(s.definition(html, at(TEMPLATE, 'title', 1))).toEqual([
      { fileName: ts, start: at(COMPONENT, 'title = '), end: at(COMPONENT, 'title = ', 5) },
    ]);
    expect(s.definition(html, at(TEMPLATE, 'shout', 1, 2))).toEqual([
      { fileName: html, start: at(TEMPLATE, 'shout'), end: at(TEMPLATE, 'shout', 5) },
    ]);
    expect(s.definition(html, at(TEMPLATE, 'u.name'))).toEqual([
      { fileName: html, start: at(TEMPLATE, 'u of'), end: at(TEMPLATE, 'u of', 1) },
    ]);
  });

  it('completes component members and properties', () => {
    const s = service();
    const members = s.completions(html, at(TEMPLATE, 'title', 2)).map((c) => c.name);
    expect(members).toEqual(expect.arrayContaining(['title', 'user', 'users']));
    expect(members.some((m) => m.startsWith('ɵ'))).toBe(false);

    const edited = TEMPLATE.replace('{{ user?.name }}', '{{ user?.na }}');
    s.setDocument(html, edited);
    const props = s.completions(html, at(edited, 'user?.na', 7));
    expect(props).toContainEqual({ name: 'name', kind: 'property' });

    // Right after the dot, where the expression doesn't parse yet.
    const typing = TEMPLATE.replace('{{ user?.name }}', '{{ user?. }}');
    s.setDocument(html, typing);
    expect(s.completions(html, at(typing, 'user?.', 6))).toEqual([
      { name: 'name', kind: 'property' },
    ]);
    expect(s.diagnostics(html).map((d) => d.code)).toContain('LIPI-1301');

    // In an empty interpolation: the component's members.
    const empty = TEMPLATE.replace('{{ user?.name }}', '{{  }}');
    s.setDocument(html, empty);
    const names = s.completions(html, at(empty, '{{  }}', 3)).map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(['title', 'user', 'users']));
    expect(names).not.toContain('__lipiCompletion');
  });
});

import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { compileFile, extractPackageMetadata, type CompileResult } from './index.js';

const ROOT = '/app/src';

function compile(files: Record<string, string>, entry = 'main.ts'): CompileResult {
  const map = new Map(Object.entries(files).map(([name, text]) => [`${ROOT}/${name}`, text]));
  return compileFile(
    map.get(`${ROOT}/${entry}`) ?? '',
    `${ROOT}/${entry}`,
    { readFile: (f) => map.get(f) ?? null },
    { scopeIdPath: entry },
  );
}

function component(template: string, extra = '', imports = ''): string {
  return [
    `import { Component, input, output, model, signal } from '@lipi-js/core';`,
    imports,
    `@Component({ selector: 'app-main', template: ${JSON.stringify(template)}${extra} })`,
    `export class Main { value = signal(1); }`,
  ].join('\n');
}

function codes(result: CompileResult): string[] {
  return result.diagnostics.map((d) => d.code);
}

const CHILD = [
  `import { Component, input, output, model } from '@lipi-js/core';`,
  `@Component({ selector: 'app-child', template: '<b>{{ name() }}</b>' })`,
  `export class Child {`,
  `  name = input.required<string>();`,
  `  size = input(1, { alias: 'width' });`,
  `  done = output<void>();`,
  `  open = model(false);`,
  `}`,
].join('\n');

describe('compileFile', () => {
  it('compiles the counter template to direct DOM instructions', () => {
    const result = compile({
      'main.ts': [
        `import { Component, signal } from '@lipi-js/core';`,
        `@Component({ selector: 'app-counter', templateUrl: './counter.html' })`,
        `export class CounterComponent {`,
        `  title = 'Welcome to LIPI';`,
        `  count = signal(0);`,
        `  increment() { this.count.update((v) => v + 1); }`,
        `}`,
      ].join('\n'),
      'counter.html':
        '<div>\n  <h1>{{ title }}</h1>\n  <h2>Count: {{ count() }}</h2>\n  <button (click)="increment()">Increase</button>\n  @if (count() > 10) {\n    <p>Maximum reached!</p>\n  }\n</div>\n',
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.components).toBe(1);
    expect(result.dependencies).toEqual([`${ROOT}/counter.html`]);
    expect(result.code).not.toContain('@Component');
    expect(result.code).not.toContain('__esDecorate');
    expect(result.code).toMatchSnapshot();
    expect(result.map).toContain('"sources"');
  });

  it('keeps imports of components used only in metadata', () => {
    const result = compile({
      'main.ts': component(
        '<app-child name="x" />',
        ', imports: [Child]',
        `import { Child } from './child.js';`,
      ),
      'child.ts': CHILD,
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain(`import { Child } from './child.js';`);
    expect(result.code).toMatch(/\$\$component\(\$\$\w+, Child,/);
  });

  it('resolves inputs, aliases, outputs and models of imported components', () => {
    const result = compile({
      'main.ts': component(
        '<app-child [name]="\'a\'" [width]="2" (done)="value.set(0)" [(open)]="flag" />',
        ', imports: [Child]',
        `import { Child } from './child';`,
      ),
      'child.ts': CHILD,
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain('"openChange"');
  });

  it('lowers other standard decorators too', () => {
    const result = compile({
      'main.ts': `function log(_t: unknown, _c: ClassDecoratorContext) {}\n@log\nexport class Plain {}`,
    });
    expect(result.components).toBe(0);
    expect(result.code).toContain('__esDecorate');
  });
});

describe('template diagnostics', () => {
  it.each<[string, string, string, string?]>([
    ['parse errors pass through', '<p>{{ a = 1 }}</p>', 'LIPI-1303'],
    ['unknown custom element', '<app-unknown />', 'LIPI-2001'],
    [
      'several matching components',
      '<app-child name="x" />',
      'LIPI-2002',
      `, imports: [Child, Child2]`,
    ],
    ['unknown input', '<app-child name="x" [nope]="1" />', 'LIPI-2003', ', imports: [Child]'],
    [
      'two-way without model',
      '<app-child name="x" [(width)]="value" />',
      'LIPI-2004',
      ', imports: [Child]',
    ],
    ['missing required input', '<app-child />', 'LIPI-2005', ', imports: [Child]'],
    [
      'content projection',
      '<app-child name="x">content</app-child>',
      'LIPI-2006',
      ', imports: [Child]',
    ],
    ['two-way on native element', '<input [(value)]="value" />', 'LIPI-2007'],
    ['event handler property', '<div [onclick]="value"></div>', 'LIPI-2008'],
    ['event handler attribute', '<div [attr.onclick]="value"></div>', 'LIPI-2008'],
    ['outerHTML', '<div [outerHTML]="value"></div>', 'LIPI-2009'],
    ['srcdoc attribute', '<iframe [attr.srcdoc]="value"></iframe>', 'LIPI-2009'],
    ['unknown pipe', '<p>{{ value() | upper }}</p>', 'LIPI-2010'],
    ['*ngIf without importing NgIf', '<p *ngIf="value"></p>', 'LIPI-2003'],
    ['exportAs without a matching directive', '<form #f="ngForm"></form>', 'LIPI-2012'],
    ['assigning a template variable', '@let x = 1; <button (click)="x = 2"></button>', 'LIPI-2013'],
    ['duplicate @let', '@let x = 1; @let x = 2;', 'LIPI-2014'],
    ['duplicate reference', '<i #r></i><b #r></b>', 'LIPI-2014'],
    ['<tr> directly in <table>', '<table><tr><td></td></tr></table>', 'LIPI-3001'],
    ['text directly in <tr>', '<table><tbody><tr>{{ value() }}</tr></tbody></table>', 'LIPI-3001'],
    ['block element in <p>', '<p><div></div></p>', 'LIPI-3002'],
    ['nested links', '<a><span><a></a></span></a>', 'LIPI-3002'],
    [
      '<td> directly in <tbody>',
      '<table><tbody><td>{{ value() }}</td></tbody></table>',
      'LIPI-3001',
    ],
    ['<div> in <table>', '<table><div>{{ value() }}</div></table>', 'LIPI-3001'],
    ['<span> in <tr>', '<table><tbody><tr><span></span></tr></tbody></table>', 'LIPI-3001'],
    ['nested forms', '<form><div><form></form></div></form>', 'LIPI-3002'],
    ['nested buttons', '<button><button></button></button>', 'LIPI-3002'],
    ['modifier on non-key event', '<button (click.prevent)="value.set(1)"></button>', 'LIPI-3003'],
  ])('%s → %s', (_label, template, code, extra = '') => {
    const imports = `import { Child } from './child.js';\nimport { Child2 } from './child2.js';`;
    const child2 = CHILD.replace('class Child', 'class Child2');
    const result = compile({
      'main.ts': component(template, extra, imports),
      'child.ts': CHILD,
      'child2.ts': child2,
    });
    expect(codes(result)).toContain(code);
  });

  it('reports template diagnostics against the template file', () => {
    const result = compile({
      'main.ts': `import { Component } from '@lipi-js/core';\n@Component({ selector: 'x-a', templateUrl: './a.html' })\nexport class A {}`,
      'a.html': '<div>\n  <app-nope />\n</div>',
    });
    const d = result.diagnostics[0];
    expect(d?.code).toBe('LIPI-2001');
    expect(d?.source.url).toBe(`${ROOT}/a.html`);
    expect(d?.source.location(d.span.start)).toMatchObject({ line: 2, column: 4 });
  });

  it('wraps DOM bindings by security context (ADR-031)', () => {
    const result = compile({
      'main.ts': component(
        '<div [innerHTML]="value()"></div><iframe [srcdoc]="value()" [src]="value()"></iframe>' +
          '<img [src]="value()" [srcset]="value()"><a [href]="value()" [attr.title]="value()"></a>' +
          '<embed [src]="value()"><object [data]="value()"></object><link [attr.href]="value()">',
      ),
    });
    expect(result.diagnostics).toEqual([]);
    const code = result.code;
    expect(code.match(/\$\$sanitizeHtmlBinding\(/g)).toHaveLength(2);
    expect(code.match(/\$\$sanitizeResourceUrl\(/g)).toHaveLength(4); // iframe src, embed src, object data, link href
    expect(code.match(/\$\$sanitizeSrcset\(/g)).toHaveLength(1);
    expect(code.match(/\$\$sanitizeUrl\(/g)).toHaveLength(2); // img src, a href
  });

  it('accepts a valid template without diagnostics', () => {
    const result = compile({
      'main.ts': component(
        '@for (x of [1, 2]; track x; let i = $index) { <span [class.odd]="i % 2 === 1">{{ x }}</span> } @empty { none }',
      ),
    });
    expect(result.diagnostics).toEqual([]);
  });
});

describe('metadata diagnostics', () => {
  it.each<[string, string, string]>([
    [
      'non-literal selector',
      `const s = 'x';\n@Component({ selector: s, template: '' })\nexport class A {}`,
      "'selector' must be a string literal",
    ],
    [
      'missing template',
      `@Component({ selector: 'x' })\nexport class A {}`,
      "needs a 'template' or 'templateUrl'",
    ],
    [
      'unknown option',
      `@Component({ template: '', templateURL: 'x' })\nexport class A {}`,
      "Unknown @Component option 'templateURL'",
    ],
    [
      'spread metadata',
      `const m = {};\n@Component({ ...m, template: '' })\nexport class A {}`,
      'plain `key: value`',
    ],
    [
      'bad imports',
      `@Component({ template: '', imports: list })\nexport class A {}\nconst list: never[] = [];`,
      "'imports' must be an array literal",
    ],
    [
      'not a component import',
      `class B {}\n@Component({ template: '', imports: [B] })\nexport class A {}`,
      "'B' is not a @Component, @Directive or @Pipe class",
    ],
    [
      'package without LIPI metadata',
      `import { X } from 'some-lib';\n@Component({ template: '', imports: [X] })\nexport class A {}`,
      'has no LIPI metadata',
    ],
    [
      'missing template file',
      `@Component({ templateUrl: './missing.html' })\nexport class A {}`,
      "Can't read './missing.html'",
    ],
    [
      'scss style',
      `@Component({ template: '', styleUrl: './a.scss' })\nexport class A {}`,
      'Only .css style files',
    ],
    [
      'invalid selector',
      `@Component({ selector: 'a b', template: '' })\nexport class A {}`,
      'combinators are not supported',
    ],
  ])('%s', (_label, body, message) => {
    const result = compile({ 'main.ts': `import { Component } from '@lipi-js/core';\n${body}` });
    expect(result.diagnostics.map((d) => d.message).join('\n')).toContain(message);
  });

  it('points [(ngModel)] without the forms import to FormsModule (LIPI-2007)', () => {
    const result = compile({ 'main.ts': component('<input [(ngModel)]="name" />') });
    expect(codes(result)).toEqual(['LIPI-2007']);
    expect(result.diagnostics[0]?.message).toContain('on <input>');
    expect(result.diagnostics[0]?.hint).toContain(
      "Add FormsModule (or NgModel) from @lipi-js/forms to the 'imports' of Main",
    );
  });

  it('reports an invalid selector once, under LIPI-2015', () => {
    for (const decorator of ['Component', 'Directive']) {
      const result = compile({
        'main.ts': `import { ${decorator} } from '@lipi-js/core';\n@${decorator}({ selector: 'a b', template: '' })\nexport class A {}`,
      });
      expect(codes(result)).toEqual(['LIPI-2015']);
      expect(result.diagnostics[0]?.message).toMatch(
        /^Invalid selector 'a b' at position \d+: combinators/,
      );
    }
  });

  it('ignores decorators named Component that are not from @lipi-js/core', () => {
    const result = compile({
      'main.ts': `function Component(_m: unknown) { return (_c: unknown, _x: unknown) => {}; }\n@Component({})\nexport class A {}`,
    });
    expect(result.components).toBe(0);
    expect(result.diagnostics).toEqual([]);
  });
});

describe('expression literals', () => {
  it('emits Infinity and NaN (which JSON has not)', () => {
    const result = compile({ 'main.ts': component('{{ value() + 1e999 }}') });
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain('+ Infinity)');
  });
});

describe('providers', () => {
  it('passes providers through as written and keeps their imports', () => {
    const result = compile({
      'main.ts': [
        `import { Component, InjectionToken } from '@lipi-js/core';`,
        `import { Store } from './store.js';`,
        `const TOKEN = new InjectionToken<string>('T');`,
        `@Component({ template: '', providers: [Store, { provide: TOKEN,`,
        `  useValue: 'x' }] })`,
        `export class A {}`,
      ].join('\n'),
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain(`import { Store } from './store.js';`);
    expect(result.code).toMatch(/providers: \[Store, \{ provide: TOKEN,\s+useValue: 'x' \}\]/);
  });

  it('lowers provider expressions like the rest of the file', () => {
    const result = compile({
      'main.ts': [
        `import { Component } from '@lipi-js/core';`,
        `import { Store } from './store.js';`,
        `export const banner = "see //# sourceMappingURL=x.map and __lipi_define_0__(x);";`,
        `@Component({`,
        `  template: '',`,
        `  providers: [`,
        `    Store, // the store`,
        `    { provide: 'a', useValue: <number>1 },`,
        `    { provide: 'b', useFactory: () => { const s = new Store(); return s as any; } },`,
        `    { provide: 'c', useValue: \`line1`,
        `line2\` satisfies string },`,
        `  ],`,
        `})`,
        `export class A {}`,
      ].join('\n'),
    });
    expect(result.diagnostics).toEqual([]);
    const syntax = ts.transpileModule(result.code, { reportDiagnostics: true });
    expect(syntax.diagnostics).toEqual([]);
    expect(result.code).not.toMatch(/ as any|<number>|satisfies|sourceMappingURL=(?!x\.map)/);
    expect(result.code).toContain('"see //# sourceMappingURL=x.map and __lipi_define_0__(x);"');
    expect(result.code).toContain('`line1\nline2`');
    expect(result.code).toMatch(/providers: \[\s*Store,/);
  });
});

describe('directives, pipes and projection', () => {
  const DIR = [
    `import { Directive, Pipe, Component, input } from '@lipi-js/core';`,
    `@Directive({ selector: '[appTip]', exportAs: 'tip' })`,
    `export class Tip { appTip = input.required<string>(); level = input.required<number>(); }`,
    `@Pipe({ name: 'twice' })`,
    `export class Twice { transform(v: number) { return v * 2; } }`,
    `@Component({ selector: 'x-card', template: '<header><ng-content select="[title]" /></header><ng-content />' })`,
    `export class Card {}`,
    `@Component({ selector: 'x-bare', template: '<p>bare</p>' })`,
    `export class Bare {}`,
  ].join('\n');

  const host = (template: string, imports: string): string =>
    [
      `import { Component } from '@lipi-js/core';`,
      `import { ${imports} } from './lib.js';`,
      `@Component({ selector: 'x-main', template: ${JSON.stringify(template)}, imports: [${imports}] })`,
      `export class Main { n = 2; }`,
    ].join('\n');

  it('expands declaration groups (local, other files, nested, packages) into indexed references', () => {
    const lib = [
      `import { Directive, Pipe } from '@lipi-js/core';`,
      `@Directive({ selector: '[appA]' }) export class A {}`,
      `@Directive({ selector: '[appB]' }) export class B {}`,
      `@Pipe({ name: 'p' }) export class P { transform(v: unknown) { return v; } }`,
      `export const INNER = [B, P] as const;`,
      `export const ALL = [A, INNER];`,
    ].join('\n');
    const result = compile({
      'main.ts': host('<i appA appB>{{ n | p }}</i>', 'ALL'),
      'lib.ts': lib,
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain('[[ALL[0], ');
    expect(result.code).toContain('[ALL[1][0], ');
    expect(result.code).toContain('$$pipe(ALL[1][1], $$c.injector)');

    const metadata = JSON.stringify(extractPackageMetadata([{ fileName: '/lib.ts', text: lib }]));
    const fromPackage = compileFile(
      [
        `import { Component } from '@lipi-js/core';`,
        `import { ALL } from 'some-lib';`,
        `@Component({ selector: 'x-main', template: '<i appB></i>', imports: [ALL] })`,
        `export class Main {}`,
      ].join('\n'),
      `${ROOT}/main.ts`,
      { readFile: () => null, readPackageMetadata: () => metadata },
      { scopeIdPath: 'main.ts' },
    );
    expect(fromPackage.diagnostics).toEqual([]);
    expect(fromPackage.code).toContain('[[ALL[1][0], ');

    // A declaration reachable through two groups is in scope once.
    const twice = compile({ 'main.ts': host('<i appB></i>', 'ALL, INNER'), 'lib.ts': lib });
    expect(twice.diagnostics).toEqual([]);
    expect(twice.code.match(/\[ALL\[1\]\[0\], |\[INNER\[0\], /g)).toHaveLength(1);
  });

  it('reports groups containing non-declarations', () => {
    const result = compile({
      'main.ts': host('<i></i>', 'MIXED'),
      'lib.ts': `export class Service {}\nexport const MIXED = [Service];`,
    });
    expect(result.diagnostics.map((d) => d.message)).toEqual([
      expect.stringContaining("'Service' is not a @Component, @Directive or @Pipe class"),
    ]);
  });

  it('extracts only arrays made of declarations as groups', () => {
    const meta = extractPackageMetadata([
      {
        fileName: '/lib.ts',
        text: [
          `import { Directive } from '@lipi-js/core';`,
          `@Directive({ selector: '[a]' }) export class A {}`,
          `export class NotADeclaration {}`,
          `export const GROUP = [A];`,
          `export const OUTER = [GROUP, A];`,
          `export const PROVIDERS = [NotADeclaration];`,
          `const PRIVATE = [A];`,
        ].join('\n'),
      },
    ]);
    expect(meta.declarations.filter((d) => d.kind === 'group')).toEqual([
      { kind: 'group', name: 'GROUP', members: ['A'] },
      { kind: 'group', name: 'OUTER', members: ['GROUP', 'A'] },
    ]);
  });

  it('parenthesizes object literals, which are arrow-function bodies in getters', () => {
    const result = compile({
      'main.ts': host('<span [appTip]="\'a\'" [level]="{ n: 1 }"></span>', 'Tip'),
      'lib.ts': DIR,
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain('"level": () => ({ "n": 1 })');
  });

  it('accepts custom elements selected by a directive by name, not by attribute', () => {
    const lib = [
      `import { Directive } from '@lipi-js/core';`,
      `@Directive({ selector: 'x-outlet' })`,
      `export class Outlet {}`,
      `@Directive({ selector: '[appMark]' })`,
      `export class Mark {}`,
    ].join('\n');
    const ok = compile({ 'main.ts': host('<x-outlet />', 'Outlet'), 'lib.ts': lib });
    expect(ok.diagnostics).toEqual([]);
    expect(ok.code).toMatch(/\$\$directives\(\$\$ei\d+, \[\[Outlet, /);
    const bad = compile({ 'main.ts': host('<x-other appMark />', 'Mark'), 'lib.ts': lib });
    expect(codes(bad)).toEqual(['LIPI-2001']);
  });

  it('compiles directive, pipe, template-ref and projection usage', () => {
    const result = compile({
      'main.ts': host(
        '<span [appTip]="\'hi\'" [level]="1" #t="tip">{{ n | twice }}</span><x-card><h1 title>T</h1><p>body</p></x-card>',
        'Tip, Twice, Card',
      ),
      'lib.ts': DIR,
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toMatch(/\$\$directives\(\$\$ei\d+, \[\[Tip, \{ inputs: \{ "appTip"/);
    expect(result.code).toMatch(/\$\$pipe\(Twice, \$\$c\.injector\)/);
    expect(result.code).toMatch(/\$\$component\(\$\$\w+, Card, [\s\S]*\[\(\) => \{/);
  });

  it.each<[string, string, string, string]>([
    // A static appTip attribute sets the appTip input; level stays missing.
    ['missing required directive input', '<span appTip></span>', 'Tip', 'LIPI-2005'],
    ['ng-container with bindings', '<ng-container [title]="n"></ng-container>', 'Tip', 'LIPI-2017'],
    ['ng-content with other attributes', '<ng-content class="x" />', 'Tip', 'LIPI-2018'],
    [
      'content into a component without ng-content',
      '<x-bare>content</x-bare>',
      'Bare',
      'LIPI-2006',
    ],
    ['unknown input on ng-template', '<ng-template [ngIf]="n"></ng-template>', 'Tip', 'LIPI-2003'],
  ])('%s → %s', (_label, template, imports, code) => {
    const result = compile({ 'main.ts': host(template, imports), 'lib.ts': DIR });
    expect(codes(result)).toContain(code);
  });

  it('reads package metadata through the host', () => {
    const metadata = JSON.stringify({
      version: 1,
      declarations: [{ kind: 'pipe', name: 'Shout', pipeName: 'shout', pure: true }],
    });
    const result = compileFile(
      `import { Component } from '@lipi-js/core';\nimport { Shout } from 'some-lib';\n@Component({ template: '{{ 1 | shout }}', imports: [Shout] })\nexport class A {}`,
      '/app/a.ts',
      {
        readFile: () => null,
        readPackageMetadata: (name) => (name === 'some-lib' ? metadata : null),
      },
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain('$$pipe(Shout, $$c.injector)');
  });

  it.each([
    ['invalid JSON', '{', /is invalid: /],
    ['no declarations', '{"version":1}', /'declarations' array/],
    [
      'an invalid selector',
      JSON.stringify({
        version: 1,
        declarations: [
          { kind: 'directive', name: 'Shout', selector: '[', inputs: {}, outputs: [] },
        ],
      }),
      /declaration 'Shout' has an invalid selector/,
    ],
  ])('reports package metadata with %s as a diagnostic', (_label, metadata, message) => {
    const result = compileFile(
      `import { Component } from '@lipi-js/core';\nimport { Shout } from 'some-lib';\n@Component({ template: '', imports: [Shout] })\nexport class A {}`,
      '/app/a.ts',
      { readFile: () => null, readPackageMetadata: () => metadata },
    );
    expect(result.diagnostics.map((d) => d.message).join('\n')).toMatch(message);
  });
});

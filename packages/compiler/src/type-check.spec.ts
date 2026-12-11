import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkProject, type CheckProjectResult } from './type-check.js';

const PACKAGES = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

let dir: string;

/** Writes `files` into a fresh `src/` of the test project and type-checks it. */
function check(files: Record<string, string>): CheckProjectResult {
  rmSync(join(dir, 'src'), { recursive: true, force: true });
  for (const [name, text] of Object.entries(files)) {
    const file = join(dir, 'src', name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return checkProject({ project: join(dir, 'tsconfig.json') });
}

/** `CODE line:column [source text] first message line`, for compact assertions. */
function summary(result: CheckProjectResult): string[] {
  return result.diagnostics.map((d) => {
    const at = d.source.location(d.span.start);
    const text = d.source.text.slice(d.span.start, d.span.end);
    return `${d.code} ${String(at.line)}:${String(at.column)} [${text}] ${d.message.split('\n')[0] ?? ''}`;
  });
}

/** Child component and pipe used by the templates below. */
const SHARED = `
import { Component, input, model, output, Pipe } from '@lipi-js/core';

@Component({ selector: 'app-child', template: '' })
export class ChildComponent {
  readonly count = input<number>(0);
  readonly value = model<number>(0);
  readonly changed = output<string>();
}

@Pipe({ name: 'double' })
export class DoublePipe {
  transform(value: number, times = 2): number {
    return value * times;
  }
}
`;

/** A component file whose template is `template` (in `app.component.html`). */
function app(template: string, members: string): Record<string, string> {
  return {
    'shared.ts': SHARED,
    'app.component.html': template,
    'app.component.ts': `import { Component, signal } from '@lipi-js/core';
import { ChildComponent, DoublePipe } from './shared';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  imports: [ChildComponent, DoublePipe],
})
export class AppComponent {
${members}
}
void signal;
`,
  };
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'lipi-type-check-'));
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        lib: ['ES2022', 'DOM', 'DOM.Iterable'],
        strict: true,
        noUnusedLocals: true,
        noUnusedParameters: true,
        skipLibCheck: true,
        types: [],
        customConditions: ['@lipi-js/source'],
        paths: { '@lipi-js/core': [join(PACKAGES, 'core/src/index.ts')] },
      },
      include: ['src'],
    }),
  );
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('checkProject', () => {
  it('accepts a correct template, including private members and narrowing', () => {
    const result = check(
      app(
        `<h1>{{ title }} {{ count() | double: 3 }}</h1>
@if (user; as u) { <p>{{ u.name.toUpperCase() }}</p> }
@if (user) { <p>{{ user.name }}</p> }
@for (item of items(); track item.id; let i = $index) { <li>{{ i + 1 }}. {{ item.label }}</li> } @empty { <li>none</li> }
@let total = count() * 2;
<input #box (input)="onText(box.value)" (keydown.enter)="onKey($event)" />
<app-child [count]="total" [(value)]="amount" (changed)="onText($event)" />
@switch (mode) { @case ('a') { A } @default { other } }`,
        `  title = 'Hello';
  private readonly secret = 1;
  protected readonly count = signal(1);
  readonly amount = signal(2);
  user: { name: string } | null = null;
  mode: 'a' | 'b' = 'a';
  readonly items = signal([{ id: 1, label: 'one' }]);
  onText(text: string): void { void text; void this.secret; }
  onKey(event: KeyboardEvent): void { void event; }`,
      ),
    );
    expect(summary(result)).toEqual([]);
    expect(result.templates).toBe(2);
  });

  it('reports unknown members at the name, with the TypeScript message', () => {
    const result = check(app(`<p>{{ titel }}</p>`, `  title = 'x';`));
    expect(summary(result)).toEqual([
      "LIPI-2030 1:7 [titel] Property 'titel' does not exist on type 'AppComponent'. Did you mean 'title'? (TS2551)",
    ]);
    expect(result.diagnostics[0]?.source.url).toBe(join(dir, 'src/app.component.html'));
  });

  it('checks calls, narrowing and possibly-null values', () => {
    const result = check(
      app(
        `<button (click)="inc('x')">+</button>\n<p>{{ user.name }}</p>`,
        `  user: { name: string } | null = null;\n  inc(by: number): void { void by; }`,
      ),
    );
    expect(summary(result)).toEqual([
      "LIPI-2030 1:22 ['x'] Argument of type 'string' is not assignable to parameter of type 'number'. (TS2345)",
      "LIPI-2030 2:7 [user] 'user' is possibly 'null'. (TS18047)",
    ]);
  });

  it('types @for items and context variables, and @let values', () => {
    const result = check(
      app(
        `@for (u of users; track u.id; let i = $index) { {{ u.nmae }} {{ i.toUpperCase() }} }
@let n = count();
{{ n.toUpperCase() }}`,
        `  users = [{ id: 1, name: 'a' }];\n  count = signal(1);`,
      ),
    );
    expect(summary(result)).toEqual([
      "LIPI-2030 1:54 [nmae] Property 'nmae' does not exist on type '{ id: number; name: string; }'. (TS2339)",
      "LIPI-2030 1:67 [toUpperCase] Property 'toUpperCase' does not exist on type 'number'. (TS2339)",
      "LIPI-2030 3:6 [toUpperCase] Property 'toUpperCase' does not exist on type 'number'. (TS2339)",
    ]);
  });

  it('checks component inputs, static attributes, two-way bindings and output $event', () => {
    const result = check(
      app(
        `<app-child [count]="'x'" />
<app-child count="3" />
<app-child [(value)]="name" />
<app-child (changed)="setCount($event)" />`,
        `  name = signal('a');\n  setCount(n: number): void { void n; }`,
      ),
    );
    expect(summary(result)).toEqual([
      "LIPI-2030 1:21 ['x'] Argument of type 'string' is not assignable to parameter of type 'number'. (TS2345)",
      "LIPI-2030 2:19 [3] Argument of type 'string' is not assignable to parameter of type 'number'. (TS2345)",
      "LIPI-2030 3:23 [name] Argument of type 'string' is not assignable to parameter of type 'number'. (TS2345)",
      "LIPI-2030 3:12 [[(value)]=\"name\"] Argument of type 'number' is not assignable to parameter of type 'string'. (TS2345)",
      "LIPI-2030 4:32 [$event] Argument of type 'string' is not assignable to parameter of type 'number'. (TS2345)",
    ]);
  });

  it('types DOM events, element references and pipe arguments', () => {
    const result = check(
      app(
        `<input #box (input)="show($event.target.value)" />
<button (click)="show(box.valu)">go</button>
{{ 'x' | double }}`,
        `  show(text: string): void { void text; }`,
      ),
    );
    expect(summary(result)).toEqual([
      "LIPI-2030 1:27 [$event.target] '$event.target' is possibly 'null'. (TS18047)",
      "LIPI-2030 1:41 [value] Property 'value' does not exist on type 'EventTarget'. (TS2339)",
      "LIPI-2030 2:27 [valu] Property 'valu' does not exist on type 'HTMLInputElement'. Did you mean 'value'? (TS2551)",
      "LIPI-2030 3:4 ['x'] Argument of type 'string' is not assignable to parameter of type 'number'. (TS2345)",
    ]);
  });

  it('checks @switch cases against the switched value', () => {
    const result = check(app(`@switch (mode) { @case ('c') { C } }`, `  mode: 'a' | 'b' = 'a';`));
    expect(summary(result)).toEqual([
      'LIPI-2030 1:25 [\'c\'] Type \'"c"\' is not comparable to type \'"a" | "b"\'. (TS2678)',
    ]);
  });

  it('reports TypeScript errors in code at their original positions', () => {
    const files = app(`<p>{{ title }}</p>`, `  title = 'x';`);
    files['app.component.ts'] =
      `${files['app.component.ts'] ?? ''}const wrong: number = 'a';\nvoid wrong;\n`;
    const result = check(files);
    expect(summary(result)).toEqual([
      "TS2322 13:7 [wrong] Type 'string' is not assignable to type 'number'.",
    ]);
  });

  it('also returns the compiler errors, unless asked not to', () => {
    const files = app(`<p>{{ title | nope }}</p>`, `  title = 'x';`);
    check(files);
    const withErrors = checkProject({ project: join(dir, 'tsconfig.json') });
    expect(withErrors.diagnostics.map((d) => d.code)).toContain('LIPI-2010');
    const typesOnly = checkProject({
      project: join(dir, 'tsconfig.json'),
      includeCompilerErrors: false,
    });
    expect(typesOnly.diagnostics.map((d) => d.code)).not.toContain('LIPI-2010');
  });

  it('reports a missing tsconfig', () => {
    const result = checkProject({ project: join(dir, 'missing.json') });
    expect(result.diagnostics.map((d) => d.code)).toEqual(['TS5083']);
  });
});

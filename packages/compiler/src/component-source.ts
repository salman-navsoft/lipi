/**
 * Static reading of `@Component` classes from TypeScript source: decorator
 * metadata and the class's input()/output()/model() fields. Everything is
 * read from syntax only; values must be statically analyzable.
 */
import ts from 'typescript';
import {
  parseSelector,
  SelectorError,
  type ComponentMeta,
  type PipeMeta,
} from '@lipi-js/compiler-analysis';

/** A problem in a TypeScript file (offsets into that file). */
export interface SourceProblem {
  readonly message: string;
  readonly start: number;
  readonly end: number;
  /** The diagnostic code (default LIPI-2020). */
  readonly code?: string;
}

export type StaticImport =
  | { readonly kind: 'identifier'; readonly name: string; readonly node: ts.Identifier }
  | { readonly kind: 'invalid'; readonly node: ts.Node };

export interface ComponentDeclaration {
  readonly node: ts.ClassDeclaration;
  readonly decorator: ts.Decorator;
  readonly className: string;
  readonly selector: string | null;
  readonly template:
    | {
        readonly kind: 'inline';
        readonly text: string;
        /**
         * Offset of the template text in the TypeScript file, when the literal
         * has no escapes (so template offsets map 1:1 to file offsets).
         */
        readonly start: number | null;
      }
    | { readonly kind: 'url'; readonly url: string }
    | null;
  readonly styles: readonly string[];
  readonly styleUrls: readonly string[];
  readonly encapsulation: 'emulated' | 'none' | 'shadow-dom';
  readonly imports: readonly StaticImport[];
  /** Identifiers referenced by `providers` (kept imported). */
  readonly providerIdentifiers: readonly string[];
  /** Selector, inputs and outputs, for matching this component in templates. */
  readonly meta: ComponentMeta;
  readonly problems: SourceProblem[];
}

/** Local names of the bindings imported from '@lipi-js/core'. */
function coreImports(sf: ts.SourceFile): Map<string, string> {
  const local = new Map<string, string>(); // local name → exported name
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    if (stmt.moduleSpecifier.text !== '@lipi-js/core') continue;
    const bindings = stmt.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const el of bindings.elements)
        local.set(el.name.text, (el.propertyName ?? el.name).text);
    }
  }
  return local;
}

function stringValue(node: ts.Expression): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

function problem(node: ts.Node, sf: ts.SourceFile, message: string): SourceProblem {
  return { message, start: node.getStart(sf), end: node.getEnd() };
}

/** An invalid selector, reported under its own code (the message carries it as a prefix). */
function selectorProblem(node: ts.Node, sf: ts.SourceFile, error: SelectorError): SourceProblem {
  const message = error.message.replace(/^LIPI-2015: /, '');
  return { message, start: node.getStart(sf), end: node.getEnd(), code: 'LIPI-2015' };
}

/** Reads `{ alias: '…' }` from an options object literal. */
function aliasOf(arg: ts.Expression | undefined): string | null {
  if (arg === undefined || !ts.isObjectLiteralExpression(arg)) return null;
  for (const p of arg.properties) {
    if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'alias') {
      return stringValue(p.initializer);
    }
  }
  return null;
}

/** Finds `field = input(…)`, `input.required(…)`, `output(…)`, `model(…)` members. */
function readMembers(
  node: ts.ClassDeclaration,
  core: Map<string, string>,
): Pick<ComponentMeta, 'inputs' | 'outputs'> & { outputFields: ReadonlyMap<string, string> } {
  const inputs = new Map<string, { field: string; required: boolean }>();
  const outputs = new Set<string>();
  const outputFields = new Map<string, string>();
  for (const member of node.members) {
    if (
      !ts.isPropertyDeclaration(member) ||
      !member.initializer ||
      !ts.isCallExpression(member.initializer)
    )
      continue;
    if (!ts.isIdentifier(member.name)) continue;
    const field = member.name.text;
    const call = member.initializer;
    let fn: string | undefined;
    let required = false;
    if (ts.isIdentifier(call.expression)) {
      fn = core.get(call.expression.text);
    } else if (
      ts.isPropertyAccessExpression(call.expression) &&
      ts.isIdentifier(call.expression.expression) &&
      call.expression.name.text === 'required'
    ) {
      fn = core.get(call.expression.expression.text);
      required = true;
    }
    if (fn === 'input' || fn === 'model') {
      const options = required ? call.arguments[0] : call.arguments[1];
      const name = aliasOf(options) ?? field;
      inputs.set(name, { field, required });
      if (fn === 'model') {
        outputs.add(`${name}Change`);
        outputFields.set(`${name}Change`, field);
      }
    } else if (fn === 'output') {
      const name = aliasOf(call.arguments[0]) ?? field;
      outputs.add(name);
      outputFields.set(name, field);
    }
  }
  return { inputs, outputs, outputFields };
}

export function findComponents(sf: ts.SourceFile): ComponentDeclaration[] {
  const core = coreImports(sf);
  const found: ComponentDeclaration[] = [];

  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node)) {
      for (const decorator of ts.getDecorators(node) ?? []) {
        const call = decorator.expression;
        if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) continue;
        if (core.get(call.expression.text) !== 'Component') continue;
        found.push(readComponent(node, decorator, call, sf, core));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function readComponent(
  node: ts.ClassDeclaration,
  decorator: ts.Decorator,
  call: ts.CallExpression,
  sf: ts.SourceFile,
  core: Map<string, string>,
): ComponentDeclaration {
  const problems: SourceProblem[] = [];
  const className = node.name?.text ?? '';
  if (className === '') problems.push(problem(node, sf, '@Component classes must have a name.'));

  let selector: string | null = null;
  let template: ComponentDeclaration['template'] = null;
  const styles: string[] = [];
  const styleUrls: string[] = [];
  let encapsulation: ComponentDeclaration['encapsulation'] = 'emulated';
  const imports: StaticImport[] = [];
  const providerIdentifiers: string[] = [];

  const arg = call.arguments[0];
  if (arg === undefined || !ts.isObjectLiteralExpression(arg)) {
    problems.push(
      problem(call, sf, '@Component(...) needs an object literal with the component metadata.'),
    );
  } else {
    for (const prop of arg.properties) {
      if (
        !ts.isPropertyAssignment(prop) ||
        !(ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))
      ) {
        problems.push(
          problem(
            prop,
            sf,
            'Component metadata must use plain `key: value` properties (no spreads or methods).',
          ),
        );
        continue;
      }
      const key = prop.name.text;
      const value = prop.initializer;
      const needString = (): string | null => {
        const s = stringValue(value);
        if (s === null)
          problems.push(
            problem(value, sf, `'${key}' must be a string literal so the compiler can read it.`),
          );
        return s;
      };
      switch (key) {
        case 'selector':
          selector = needString();
          break;
        case 'template': {
          const s = needString();
          if (s !== null) {
            const start = value.getStart(sf) + 1;
            const raw = sf.text.slice(start, value.getEnd() - 1);
            template = { kind: 'inline', text: s, start: raw === s ? start : null };
          }
          break;
        }
        case 'templateUrl': {
          const s = needString();
          if (s !== null) template = { kind: 'url', url: s };
          break;
        }
        case 'styleUrl': {
          const s = needString();
          if (s !== null) styleUrls.push(s);
          break;
        }
        case 'styles':
        case 'styleUrls': {
          const list = ts.isArrayLiteralExpression(value)
            ? [...value.elements]
            : key === 'styles'
              ? [value]
              : null;
          if (list === null) {
            problems.push(problem(value, sf, `'${key}' must be an array of string literals.`));
            break;
          }
          for (const el of list) {
            const s = stringValue(el);
            if (s === null)
              problems.push(problem(el, sf, `'${key}' entries must be string literals.`));
            else (key === 'styles' ? styles : styleUrls).push(s);
          }
          break;
        }
        case 'encapsulation': {
          let mode: string | null = stringValue(value);
          if (
            mode === null &&
            ts.isPropertyAccessExpression(value) &&
            ts.isIdentifier(value.expression)
          ) {
            if (core.get(value.expression.text) === 'ViewEncapsulation') {
              mode =
                { Emulated: 'emulated', None: 'none', ShadowDom: 'shadow-dom' }[value.name.text] ??
                null;
            }
          }
          if (mode === 'emulated' || mode === 'none' || mode === 'shadow-dom') encapsulation = mode;
          else
            problems.push(
              problem(
                value,
                sf,
                "'encapsulation' must be ViewEncapsulation.Emulated, None or ShadowDom.",
              ),
            );
          break;
        }
        case 'imports': {
          let list: ts.Expression = value;
          if (ts.isArrowFunction(list) && !ts.isBlock(list.body)) list = list.body;
          if (ts.isParenthesizedExpression(list)) list = list.expression;
          if (!ts.isArrayLiteralExpression(list)) {
            problems.push(
              problem(
                value,
                sf,
                "'imports' must be an array literal (or an arrow function returning one).",
              ),
            );
            break;
          }
          const collect = (arr: ts.ArrayLiteralExpression): void => {
            for (const el of arr.elements) {
              if (ts.isIdentifier(el))
                imports.push({ kind: 'identifier', name: el.text, node: el });
              else if (ts.isArrayLiteralExpression(el)) collect(el);
              else imports.push({ kind: 'invalid', node: el });
            }
          };
          collect(list);
          break;
        }
        case 'providers': {
          // Providers are runtime values: the compiler emits the expression itself.
          const collect = (n: ts.Node): void => {
            if (ts.isIdentifier(n)) {
              const parent = n.parent;
              const isName =
                (ts.isPropertyAccessExpression(parent) && parent.name === n) ||
                (ts.isPropertyAssignment(parent) && parent.name === n) ||
                (ts.isMethodDeclaration(parent) && parent.name === n) ||
                ts.isParameter(parent);
              if (!isName && !providerIdentifiers.includes(n.text))
                providerIdentifiers.push(n.text);
            }
            ts.forEachChild(n, collect);
          };
          collect(value);
          break;
        }
        default:
          problems.push(problem(prop.name, sf, `Unknown @Component option '${key}'.`));
      }
    }
  }
  if (template === null)
    problems.push(problem(call, sf, "@Component needs a 'template' or 'templateUrl'."));

  let selectors: ComponentMeta['selectors'] = [];
  if (selector !== null) {
    try {
      selectors = parseSelector(selector);
    } catch (error) {
      if (error instanceof SelectorError) problems.push(selectorProblem(call, sf, error));
      else throw error;
    }
  }
  const { inputs, outputs, outputFields } = readMembers(node, core);
  return {
    node,
    decorator,
    className,
    selector,
    template,
    styles,
    styleUrls,
    encapsulation,
    imports,
    providerIdentifiers,
    meta: { name: className, selector, selectors, inputs, outputs, outputFields },
    problems,
  };
}

/** Where an identifier used in `imports` comes from. */
export type ImportOrigin =
  | { readonly kind: 'local' }
  | { readonly kind: 'module'; readonly specifier: string; readonly exportedName: string }
  | { readonly kind: 'unknown' };

export function originOf(sf: ts.SourceFile, name: string): ImportOrigin {
  for (const stmt of sf.statements) {
    if (ts.isClassDeclaration(stmt) && stmt.name?.text === name) return { kind: 'local' };
    if (
      ts.isVariableStatement(stmt) &&
      stmt.declarationList.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === name)
    ) {
      return { kind: 'local' };
    }
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const bindings = stmt.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const el of bindings.elements) {
        if (el.name.text === name) {
          return {
            kind: 'module',
            specifier: stmt.moduleSpecifier.text,
            exportedName: (el.propertyName ?? el.name).text,
          };
        }
      }
    }
  }
  return { kind: 'unknown' };
}

export interface DirectiveDeclaration {
  readonly kind: 'directive';
  readonly className: string;
  readonly meta: ComponentMeta;
  readonly problems: SourceProblem[];
}

export interface PipeDeclaration {
  readonly kind: 'pipe';
  readonly className: string;
  readonly meta: PipeMeta;
  readonly problems: SourceProblem[];
}

/** `@Directive` and `@Pipe` classes (their decorators stay as runtime decorators). */
export function findDirectivesAndPipes(
  sf: ts.SourceFile,
): (DirectiveDeclaration | PipeDeclaration)[] {
  const core = coreImports(sf);
  const found: (DirectiveDeclaration | PipeDeclaration)[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node) && node.name) {
      for (const decorator of ts.getDecorators(node) ?? []) {
        const call = decorator.expression;
        if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) continue;
        const kind = core.get(call.expression.text);
        if (kind !== 'Directive' && kind !== 'Pipe') continue;
        const problems: SourceProblem[] = [];
        const options = new Map<string, ts.Expression>();
        const arg = call.arguments[0];
        if (arg && ts.isObjectLiteralExpression(arg)) {
          for (const prop of arg.properties) {
            if (
              ts.isPropertyAssignment(prop) &&
              (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))
            ) {
              options.set(prop.name.text, prop.initializer);
            }
          }
        } else {
          problems.push(
            problem(call, sf, `@${kind}(...) needs an object literal with its metadata.`),
          );
        }
        const str = (key: string): string | null => {
          const v = options.get(key);
          if (v === undefined) return null;
          const s = stringValue(v);
          if (s === null)
            problems.push(
              problem(v, sf, `'${key}' must be a string literal so the compiler can read it.`),
            );
          return s;
        };
        const className = node.name.text;
        if (kind === 'Pipe') {
          const pipeName = str('name');
          if (pipeName === null) problems.push(problem(call, sf, "@Pipe needs a 'name'."));
          const pureNode = options.get('pure');
          const pure = pureNode === undefined || pureNode.kind !== ts.SyntaxKind.FalseKeyword;
          found.push({
            kind: 'pipe',
            className,
            meta: { name: className, pipeName: pipeName ?? '', pure },
            problems,
          });
        } else {
          const selector = str('selector');
          let selectors: ComponentMeta['selectors'] = [];
          if (selector === null) problems.push(problem(call, sf, "@Directive needs a 'selector'."));
          else {
            try {
              selectors = parseSelector(selector);
            } catch (error) {
              if (error instanceof SelectorError) problems.push(selectorProblem(call, sf, error));
              else throw error;
            }
          }
          const { inputs, outputs, outputFields } = readMembers(node, core);
          found.push({
            kind: 'directive',
            className,
            meta: {
              kind: 'directive',
              name: className,
              selector,
              selectors,
              inputs,
              outputs,
              outputFields,
              exportAs: str('exportAs'),
            },
            problems,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/**
 * A declaration group: `export const FormsModule = [NgModel, NgForm] as const;`.
 * Importing the group imports every member (groups may contain groups).
 */
export interface DeclarationGroup {
  readonly name: string;
  readonly members: readonly string[];
}

/** Exported `const` array literals whose elements are all identifiers. */
export function findDeclarationGroups(sf: ts.SourceFile): DeclarationGroup[] {
  const groups: DeclarationGroup[] = [];
  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    const exported = stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false;
    if (!exported || (stmt.declarationList.flags & ts.NodeFlags.Const) === 0) continue;
    for (const d of stmt.declarationList.declarations) {
      let init = d.initializer;
      while (init !== undefined && (ts.isAsExpression(init) || ts.isSatisfiesExpression(init)))
        init = init.expression;
      if (!ts.isIdentifier(d.name) || init === undefined || !ts.isArrayLiteralExpression(init))
        continue;
      if (init.elements.length === 0 || !init.elements.every(ts.isIdentifier)) continue;
      groups.push({
        name: d.name.text,
        members: init.elements.map((e) => (e as ts.Identifier).text),
      });
    }
  }
  return groups;
}

/** Shape of a package's `lipi-metadata.json`. */
export interface PackageMetadata {
  readonly version: 1;
  readonly declarations: readonly (
    | {
        readonly kind: 'component' | 'directive';
        readonly name: string;
        readonly selector: string;
        readonly inputs: Readonly<
          Record<string, { readonly field: string; readonly required: boolean }>
        >;
        readonly outputs: readonly string[];
        /** Output name → declaring field, where they differ (aliases, `<model>Change`). */
        readonly outputFields?: Readonly<Record<string, string>>;
        readonly exportAs?: string | null;
        readonly ngContentSelectors?: readonly (string | null)[];
      }
    | {
        readonly kind: 'pipe';
        readonly name: string;
        readonly pipeName: string;
        readonly pure: boolean;
      }
    | { readonly kind: 'group'; readonly name: string; readonly members: readonly string[] }
  )[];
}

export type DeclarationMeta =
  | { readonly kind: 'component' | 'directive'; readonly meta: ComponentMeta }
  | { readonly kind: 'pipe'; readonly meta: PipeMeta }
  | { readonly kind: 'group'; readonly members: readonly string[] };

/** Throws when a package metadata declaration doesn't have the expected shape. */
function checkDeclaration(raw: unknown): void {
  if (typeof raw !== 'object' || raw === null)
    throw new Error('every declaration must be an object.');
  const d = raw as Record<string, unknown>;
  if (typeof d['name'] !== 'string') throw new Error('every declaration needs a name.');
  const where = `declaration '${d['name']}'`;
  switch (d['kind']) {
    case 'pipe':
      if (typeof d['pipeName'] !== 'string') throw new Error(`${where} needs a 'pipeName'.`);
      return;
    case 'group':
      if (!Array.isArray(d['members'])) throw new Error(`${where} needs a 'members' array.`);
      return;
    case 'component':
    case 'directive': {
      const selector = d['selector'];
      if (
        typeof selector !== 'string' ||
        typeof d['inputs'] !== 'object' ||
        d['inputs'] === null ||
        !Array.isArray(d['outputs'])
      ) {
        throw new Error(`${where} needs 'selector', 'inputs' and 'outputs'.`);
      }
      try {
        parseSelector(selector);
      } catch (error) {
        throw new Error(
          `${where} has an invalid selector: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
      return;
    }
    default:
      throw new Error(`${where} has an unknown kind.`);
  }
}

/** Converts package metadata into compiler metadata, by exported class name. */
export function readPackageMetadata(json: string): Map<string, DeclarationMeta> {
  const data = JSON.parse(json) as { declarations?: unknown } | null;
  const declarations: unknown =
    typeof data === 'object' && data !== null ? data.declarations : null;
  if (!Array.isArray(declarations)) {
    throw new Error("expected an object with a 'declarations' array.");
  }
  const out = new Map<string, DeclarationMeta>();
  for (const raw of declarations as unknown[]) {
    checkDeclaration(raw);
    const d = raw as PackageMetadata['declarations'][number];
    if (d.kind === 'pipe') {
      out.set(d.name, { kind: 'pipe', meta: { name: d.name, pipeName: d.pipeName, pure: d.pure } });
    } else if (d.kind === 'group') {
      out.set(d.name, { kind: 'group', members: d.members });
    } else {
      out.set(d.name, {
        kind: d.kind,
        meta: {
          kind: d.kind,
          name: d.name,
          selector: d.selector,
          selectors: parseSelector(d.selector),
          inputs: new Map(Object.entries(d.inputs)),
          outputs: new Set(d.outputs),
          // Fields equal output names unless listed.
          outputFields: new Map(d.outputs.map((o: string) => [o, d.outputFields?.[o] ?? o])),
          exportAs: d.exportAs ?? null,
          ...(d.ngContentSelectors ? { ngContentSelectors: d.ngContentSelectors } : {}),
        },
      });
    }
  }
  return out;
}

/**
 * Builds `lipi-metadata.json` content for a library from its TypeScript
 * sources (components, directives and pipes, by exported class name).
 */
export function extractPackageMetadata(
  sources: readonly { fileName: string; text: string }[],
): PackageMetadata {
  const declarations: PackageMetadata['declarations'][number][] = [];
  const inputsOf = (meta: ComponentMeta) =>
    Object.fromEntries(
      [...meta.inputs].map(([name, info]) => [
        name,
        { field: info.field, required: info.required },
      ]),
    );
  /** Only the entries whose field differs from the output name, to keep files small. */
  const outputFieldsOf = (meta: ComponentMeta) => {
    const differing = [...(meta.outputFields ?? [])].filter(([name, field]) => name !== field);
    return differing.length > 0 ? { outputFields: Object.fromEntries(differing) } : {};
  };
  const groups: DeclarationGroup[] = [];
  for (const { fileName, text } of sources) {
    const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    groups.push(...findDeclarationGroups(sf));
    for (const d of findDirectivesAndPipes(sf)) {
      if (d.kind === 'pipe') {
        declarations.push({
          kind: 'pipe',
          name: d.className,
          pipeName: d.meta.pipeName,
          pure: d.meta.pure,
        });
      } else {
        declarations.push({
          kind: 'directive',
          name: d.className,
          selector: d.meta.selector ?? '',
          inputs: inputsOf(d.meta),
          outputs: [...d.meta.outputs],
          ...outputFieldsOf(d.meta),
          exportAs: d.meta.exportAs ?? null,
        });
      }
    }
    for (const c of findComponents(sf)) {
      declarations.push({
        kind: 'component',
        name: c.className,
        selector: c.selector ?? '',
        inputs: inputsOf(c.meta),
        outputs: [...c.meta.outputs],
        ...outputFieldsOf(c.meta),
      });
    }
  }
  // Only arrays made entirely of declarations (or other such groups) are groups.
  const known = new Set(declarations.map((d) => d.name));
  let pending = groups;
  for (let changed = true; changed;) {
    changed = false;
    const next: DeclarationGroup[] = [];
    for (const g of pending) {
      if (g.members.every((m) => known.has(m))) {
        known.add(g.name);
        declarations.push({ kind: 'group', name: g.name, members: g.members });
        changed = true;
      } else {
        next.push(g);
      }
    }
    pending = next;
  }
  declarations.sort((a, b) => a.name.localeCompare(b.name));
  return { version: 1, declarations };
}

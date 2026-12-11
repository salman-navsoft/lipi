/**
 * Compiles one TypeScript module: every `@Component` class gets its template
 * compiled and its decorator replaced by a compiled definition. Remaining
 * TypeScript (types, other standard decorators) is lowered by
 * `ts.transpileModule`, which also produces the source map.
 */
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import { SourceFile, type Diagnostic, type TemplateNode } from '@lipi-js/compiler-ast';
import {
  analyzeTemplate,
  collectContentSlots,
  type ScopeComponent,
  type ScopePipe,
  type TemplateAnalysis,
} from '@lipi-js/compiler-analysis';
import { generateTemplate, scopeCss } from '@lipi-js/compiler-codegen';
import { flattenContainers, optimizeTemplate } from '@lipi-js/compiler-optimizer';
import { parseTemplate } from '@lipi-js/compiler-parser';
import {
  findComponents,
  findDeclarationGroups,
  findDirectivesAndPipes,
  originOf,
  readPackageMetadata,
  type ComponentDeclaration,
  type DeclarationMeta,
} from './component-source.js';

/** File access used by the compiler (the Vite plugin passes Node's fs). */
export interface CompilerHost {
  /** Returns the file's text, or `null` if it does not exist. */
  readFile(fileName: string): string | null;
  /**
   * Returns the text of the `lipi-metadata.json` of package `packageName`, as
   * resolved from `fromFile`, or `null` if the package has none.
   */
  readPackageMetadata?(packageName: string, fromFile: string): string | null;
}

/** Options for `compileFile()`. */
export interface CompileOptions {
  /** Keep template whitespace exactly as written. Default: false. */
  readonly preserveWhitespace?: boolean;
  /** Path used for stable style scope ids (e.g. relative to the project root). */
  readonly scopeIdPath?: string;
}

/** A diagnostic with the file it belongs to. */
export interface CompilerDiagnostic extends Diagnostic {
  readonly source: SourceFile;
}

/** The output of `compileFile()`: JavaScript, its source map, diagnostics and dependencies. */
export interface CompileResult {
  readonly code: string;
  readonly map: string | null;
  readonly diagnostics: CompilerDiagnostic[];
  /** Template and style files read during compilation (to watch for changes). */
  readonly dependencies: string[];
  /** Number of components compiled. */
  readonly components: number;
}

/** FNV-1a, base 36: short and stable. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

const MODULE_EXTENSIONS = ['', '.ts', '/index.ts'];

function resolveModule(fromFile: string, specifier: string, host: CompilerHost): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), specifier.replace(/\.js$/, ''));
  for (const ext of MODULE_EXTENSIONS) {
    const candidate = `${base}${ext}`;
    if (candidate.endsWith('.ts') && host.readFile(candidate) !== null) return candidate;
  }
  return null;
}

/** A component whose template was parsed and analyzed. */
export interface AnalyzedComponent {
  readonly decl: ComponentDeclaration;
  readonly templateSource: SourceFile;
  /** The optimized template nodes. */
  readonly nodes: TemplateNode[];
  readonly analysis: TemplateAnalysis;
}

/** The result of `analyzeFile()`: what code generation and type-checking build on. */
export interface FileAnalysis {
  readonly sf: ts.SourceFile;
  readonly declarations: ComponentDeclaration[];
  readonly components: AnalyzedComponent[];
  readonly diagnostics: CompilerDiagnostic[];
  readonly dependencies: string[];
  /** Reports an error in the TypeScript file. */
  readonly reportTs: (message: string, start: number, end: number, code?: string) => void;
  /** Reads a file relative to the module (recorded as a dependency); reports if missing. */
  readonly readRelated: (url: string, node: ts.Node) => string | null;
}

/**
 * Finds a module's `@Component` classes, reads, parses and analyzes their
 * templates, and resolves their template scopes. Shared by `compileFile()`
 * and the template type checker.
 */
export function analyzeFile(
  code: string,
  fileName: string,
  host: CompilerHost,
  options: CompileOptions = {},
): FileAnalysis {
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const tsSource = new SourceFile(code, fileName);
  const diagnostics: CompilerDiagnostic[] = [];
  const dependencies: string[] = [];
  const declarations = findComponents(sf);

  const report = (source: SourceFile, d: Diagnostic): void => {
    diagnostics.push({ ...d, source });
  };
  const reportTs = (message: string, start: number, end: number, code = 'LIPI-2020'): void => {
    report(tsSource, { code, message, severity: 'error', span: { start, end } });
  };

  const localOthers = findDirectivesAndPipes(sf);
  for (const d of localOthers)
    for (const p of d.problems) reportTs(p.message, p.start, p.end, p.code);
  const fileCache = new Map<
    string,
    { sf: ts.SourceFile; declarations: Map<string, DeclarationMeta> }
  >();
  /** A package's declarations, null without metadata, or the reason its metadata is invalid. */
  const packageCache = new Map<string, Map<string, DeclarationMeta> | string | null>();

  /** Template slots of a component: `<ng-content select>` list, read from its template. */
  const slotsOf = (decl: ComponentDeclaration, declFile: string): (string | null)[] => {
    if (decl.template === null) return [];
    const text =
      decl.template.kind === 'inline'
        ? decl.template.text
        : host.readFile(resolve(dirname(declFile), decl.template.url));
    if (text === null) return [];
    return collectContentSlots(flattenContainers(parseTemplate(text).nodes)).map((s) => s.select);
  };

  const declarationsOf = (
    file: string,
    text: string,
    source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS),
  ): Map<string, DeclarationMeta> => {
    const map = new Map<string, DeclarationMeta>();
    for (const g of findDeclarationGroups(source))
      map.set(g.name, { kind: 'group', members: g.members });
    for (const c of findComponents(source)) {
      map.set(c.className, {
        kind: 'component',
        meta: { ...c.meta, ngContentSelectors: slotsOf(c, file) },
      });
    }
    for (const d of findDirectivesAndPipes(source)) {
      map.set(
        d.className,
        d.kind === 'pipe' ? { kind: 'pipe', meta: d.meta } : { kind: 'directive', meta: d.meta },
      );
    }
    return map;
  };
  const localDeclarations = declarationsOf(fileName, code, sf);

  const parsedFile = (file: string) => {
    let entry = fileCache.get(file);
    if (entry === undefined) {
      const text = host.readFile(file) ?? '';
      const source = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TS,
      );
      entry = { sf: source, declarations: declarationsOf(file, text, source) };
      fileCache.set(file, entry);
    }
    return entry;
  };

  const packageDeclarations = (specifier: string): Map<string, DeclarationMeta> | string | null => {
    const packageName = specifier.startsWith('@')
      ? specifier.split('/').slice(0, 2).join('/')
      : (specifier.split('/')[0] ?? specifier);
    if (!packageCache.has(packageName)) {
      const json = host.readPackageMetadata?.(packageName, fileName) ?? null;
      let entry: Map<string, DeclarationMeta> | string | null = null;
      if (json !== null) {
        try {
          entry = readPackageMetadata(json);
        } catch (error) {
          entry = `The LIPI metadata (lipi-metadata.json) of package '${packageName}' is invalid: ${error instanceof Error ? error.message : String(error)}`;
        }
      }
      packageCache.set(packageName, entry);
    }
    return packageCache.get(packageName) ?? null;
  };

  /** Components, directives and pipes usable in `decl`'s template: itself plus its imports. */
  const scopeOf = (
    decl: ComponentDeclaration,
  ): { components: ScopeComponent[]; pipes: ScopePipe[] } => {
    const self = localDeclarations.get(decl.className);
    const components: ScopeComponent[] = [
      { meta: self?.kind === 'component' ? self.meta : decl.meta, localName: decl.className },
    ];
    const pipes: ScopePipe[] = [];
    /** Where names are looked up: a source file, or a package's metadata. */
    type Context =
      | {
          kind: 'file';
          sf: ts.SourceFile;
          file: string;
          declarations: Map<string, DeclarationMeta>;
        }
      | { kind: 'package'; declarations: Map<string, DeclarationMeta> };
    const here: Context = { kind: 'file', sf, file: fileName, declarations: localDeclarations };

    /** Adds `name` (seen from `ctx`) to the scope as `expr`; returns an error message or null. */
    const add = (ctx: Context, name: string, expr: string, depth: number): string | null => {
      if (depth > 16) return `'imports' groups are nested too deeply (at '${name}').`;
      let target: DeclarationMeta | undefined;
      let targetCtx: Context = ctx;
      if (ctx.kind === 'package') {
        target = ctx.declarations.get(name);
      } else {
        const origin = originOf(ctx.sf, name);
        if (origin.kind === 'local') {
          target = ctx.declarations.get(name);
        } else if (origin.kind === 'module') {
          if (origin.specifier.startsWith('.')) {
            const file = resolveModule(ctx.file, origin.specifier, host);
            if (file === null) return `Can't find module '${origin.specifier}' to read '${name}'.`;
            const parsed = parsedFile(file);
            targetCtx = { kind: 'file', file, ...parsed };
            target = parsed.declarations.get(origin.exportedName);
          } else {
            const pkg = packageDeclarations(origin.specifier);
            if (pkg === null) {
              return `Package '${origin.specifier}' has no LIPI metadata, so '${name}' can't be used in templates.`;
            }
            if (typeof pkg === 'string') return pkg;
            targetCtx = { kind: 'package', declarations: pkg };
            target = pkg.get(origin.exportedName);
          }
        }
      }
      if (target === undefined) {
        return `'${name}' is not a @Component, @Directive or @Pipe class (or a group of them), so it can't be imported into a template.`;
      }
      if (target.kind === 'group') {
        for (const [i, member] of target.members.entries()) {
          const problem = add(targetCtx, member, `${expr}[${String(i)}]`, depth + 1);
          if (problem !== null) return problem;
        }
        return null;
      }
      // The same declaration through two groups (e.g. FormsModule and
      // ReactiveFormsModule) is in scope once.
      if (target.kind === 'pipe') {
        if (!pipes.some((p) => p.meta === target.meta))
          pipes.push({ meta: target.meta, localName: expr });
      } else if (!components.some((c) => c.meta === target.meta)) {
        components.push({ meta: target.meta, localName: expr });
      }
      return null;
    };

    for (const entry of decl.imports) {
      if (entry.kind === 'invalid') {
        reportTs(
          "'imports' entries must be component class names.",
          entry.node.getStart(sf),
          entry.node.getEnd(),
        );
        continue;
      }
      const problem = add(here, entry.name, entry.name, 0);
      if (problem !== null) reportTs(problem, entry.node.getStart(sf), entry.node.getEnd());
    }
    return { components, pipes };
  };

  const readRelated = (url: string, node: ts.Node): string | null => {
    const file = resolve(dirname(fileName), url);
    const text = host.readFile(file);
    if (text === null) {
      reportTs(
        `Can't read '${url}' (resolved to ${file}).`,
        node.getStart(sf),
        node.getEnd(),
        'LIPI-2021',
      );
      return null;
    }
    dependencies.push(file);
    return text;
  };

  const components: AnalyzedComponent[] = [];
  for (const decl of declarations) {
    for (const p of decl.problems) reportTs(p.message, p.start, p.end, p.code);
    if (decl.template === null || decl.className === '') continue;

    const templateText =
      decl.template.kind === 'inline'
        ? decl.template.text
        : readRelated(decl.template.url, decl.decorator);
    if (templateText === null) continue;
    const templateSource = new SourceFile(
      templateText,
      decl.template.kind === 'inline'
        ? `${fileName} (template of ${decl.className})`
        : resolve(dirname(fileName), decl.template.url),
    );

    const parsed = parseTemplate(templateText);
    for (const d of parsed.diagnostics) report(templateSource, d);
    const nodes = optimizeTemplate(
      parsed.nodes,
      options.preserveWhitespace === true ? { preserveWhitespace: true } : {},
    );
    const scope = scopeOf(decl);
    const analysis = analyzeTemplate(nodes, {
      components: scope.components,
      pipes: scope.pipes,
      componentName: decl.className,
    });
    for (const d of analysis.diagnostics) report(templateSource, d);
    components.push({ decl, templateSource, nodes, analysis });
  }
  return { sf, declarations, components, diagnostics, dependencies, reportTs, readRelated };
}

/**
 * Compiles one TypeScript module's `@Component` classes and lowers it to JavaScript.
 * Template and metadata errors are returned in `diagnostics` rather than thrown.
 */
export function compileFile(
  code: string,
  fileName: string,
  host: CompilerHost,
  options: CompileOptions = {},
): CompileResult {
  const file = analyzeFile(code, fileName, host, options);
  const { sf, declarations, diagnostics, dependencies, reportTs, readRelated } = file;
  const report = (source: SourceFile, d: Diagnostic): void => {
    diagnostics.push({ ...d, source });
  };

  // ---------------------------------------------------------------------------
  // Compile every component
  // ---------------------------------------------------------------------------

  interface Compiled {
    readonly decl: ComponentDeclaration;
    readonly code: string;
    readonly renderName: string;
    readonly styles: string[];
    readonly scopeId: string;
  }
  const compiled: Compiled[] = [];
  const runtimeImports = new Set<string>();
  const coreImports = new Set<string>();

  for (const { decl, templateSource, nodes, analysis } of file.components) {
    const scopeId = hash(`${options.scopeIdPath ?? fileName}#${decl.className}`);
    const emulated = decl.encapsulation === 'emulated';
    const generated = generateTemplate(nodes, {
      componentName: decl.className,
      analysis,
      scopeAttribute: emulated ? `_lipi-c-${scopeId}` : null,
    });
    for (const d of generated.diagnostics) report(templateSource, d);
    generated.runtimeImports.forEach((n) => runtimeImports.add(n));
    generated.coreImports.forEach((n) => coreImports.add(n));

    const styles: string[] = [];
    const cssSources = [...decl.styles];
    for (const url of decl.styleUrls) {
      if (!url.endsWith('.css')) {
        reportTs(
          `Only .css style files are supported ('${url}'); preprocessors are not supported yet.`,
          decl.decorator.getStart(sf),
          decl.decorator.getEnd(),
          'LIPI-2021',
        );
        continue;
      }
      const css = readRelated(url, decl.decorator);
      if (css !== null) cssSources.push(css);
    }
    for (const css of cssSources)
      styles.push(emulated ? scopeCss(css, `_lipi-c-${scopeId}`, `_lipi-h-${scopeId}`) : css);

    compiled.push({
      decl,
      code: generated.code,
      renderName: generated.renderName,
      styles,
      scopeId,
    });
  }

  // ---------------------------------------------------------------------------
  // Emit: remove @Component decorators, add the component definitions
  // ---------------------------------------------------------------------------

  // transpileModule parses the code again, so nodes are matched by position.
  const key = (node: ts.Node): string => `${String(node.pos)}:${String(node.end)}`;
  const byClass = new Map(compiled.map((c, i) => [key(c.decl.node), i] as const));
  const componentClasses = new Set(declarations.map((d) => key(d.node)));
  const componentDecorators = new Set(declarations.map((d) => key(d.decorator)));
  const transformer: ts.TransformerFactory<ts.SourceFile> = (context) => (root) => {
    const f = context.factory;
    const visit = (node: ts.Node): ts.VisitResult<ts.Node> => {
      if (ts.isClassDeclaration(node) && componentClasses.has(key(ts.getOriginalNode(node)))) {
        const original = ts.getOriginalNode(node);
        const modifiers = node.modifiers?.filter(
          (m) => !(ts.isDecorator(m) && componentDecorators.has(key(ts.getOriginalNode(m)))),
        );
        const updated = f.updateClassDeclaration(
          node,
          modifiers,
          node.name,
          node.typeParameters,
          node.heritageClauses,
          node.members,
        );
        const index = byClass.get(key(original));
        if (index === undefined) return updated;
        const c = compiled[index] as Compiled;
        const decl = c.decl;
        const prop = (name: string, value: ts.Expression) =>
          f.createPropertyAssignment(f.createIdentifier(name), value);
        const meta = [prop('template', f.createStringLiteral(''))];
        if (decl.selector !== null)
          meta.push(prop('selector', f.createStringLiteral(decl.selector)));
        if (decl.encapsulation !== 'emulated')
          meta.push(prop('encapsulation', f.createStringLiteral(decl.encapsulation)));
        // Providers are runtime values: the decorator's expression itself, so
        // TypeScript lowers it (type assertions, comments, template literals).
        const providers = componentProviders(node, componentDecorators, key);
        if (providers !== undefined)
          meta.push(prop('providers', ts.visitNode(providers, visit) as ts.Expression));
        const template = f.createObjectLiteralExpression([
          prop('render', f.createIdentifier(c.renderName)),
          prop(
            'styles',
            f.createArrayLiteralExpression(c.styles.map((x) => f.createStringLiteral(x))),
          ),
          prop('scopeId', f.createStringLiteral(c.scopeId)),
        ]);
        // `$$setComponentDef($$defineComponent(Class, meta, template), ...imports)`:
        // the extra arguments (ignored) reference the template's imported
        // classes, which keeps TypeScript from eliding their imports.
        const definition = f.createExpressionStatement(
          f.createCallExpression(f.createIdentifier('$$setComponentDef'), undefined, [
            f.createCallExpression(f.createIdentifier('$$defineComponent'), undefined, [
              f.createIdentifier(decl.className),
              f.createObjectLiteralExpression(meta),
              template,
            ]),
            ...decl.imports
              .filter((i) => i.kind === 'identifier')
              .map((i) => f.createIdentifier(i.name)),
          ]),
        );
        return [updated, definition];
      }
      return ts.visitEachChild(node, visit, context);
    };
    return ts.visitNode(root, visit) as ts.SourceFile;
  };

  const output = ts.transpileModule(code, {
    fileName,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      experimentalDecorators: false,
      useDefineForClassFields: true,
      sourceMap: true,
      inlineSources: true,
    },
    transformers: { before: [transformer] },
  });

  // Only the comment TypeScript appends as the last line.
  let js = output.outputText.replace(/\n\/\/# sourceMappingURL=[^\n]*\s*$/, '\n');

  if (compiled.length > 0) {
    const imports = [
      `import { defineComponent as $$defineComponent, setComponentDef as $$setComponentDef } from '@lipi-js/core/internal';`,
    ];
    if (coreImports.size > 0) {
      imports.push(
        `import { ${[...coreImports].map((n) => `${n} as $$${n}`).join(', ')} } from '@lipi-js/core';`,
      );
    }
    if (runtimeImports.size > 0) {
      imports.push(
        `import { ${[...runtimeImports]
          .sort()
          .map((n) => `${n} as $$${n}`)
          .join(', ')} } from '@lipi-js/runtime';`,
      );
    }
    // Appended after the original code so the TypeScript source map stays valid.
    js += `\n// ---- compiled by @lipi-js/compiler ----\n${imports.join('\n')}\n${compiled.map((c) => c.code).join('\n')}\n`;
  }

  return {
    code: js,
    map: output.sourceMapText ?? null,
    diagnostics,
    dependencies,
    components: compiled.length,
  };
}

/** The `providers` expression of a class's `@Component` decorator, if any. */
function componentProviders(
  node: ts.ClassDeclaration,
  componentDecorators: ReadonlySet<string>,
  key: (node: ts.Node) => string,
): ts.Expression | undefined {
  for (const m of node.modifiers ?? []) {
    if (!ts.isDecorator(m) || !componentDecorators.has(key(ts.getOriginalNode(m)))) continue;
    const call = m.expression;
    const options = ts.isCallExpression(call) ? call.arguments[0] : undefined;
    if (options === undefined || !ts.isObjectLiteralExpression(options)) return undefined;
    for (const p of options.properties) {
      if (
        ts.isPropertyAssignment(p) &&
        (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
        p.name.text === 'providers'
      )
        return p.initializer;
    }
  }
  return undefined;
}

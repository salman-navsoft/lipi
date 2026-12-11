/**
 * Generates API_REFERENCE.md from the public entry points of the published
 * packages (the "." and "./testing" exports; "./internal" is not public),
 * skipping packages whose `lipi.stability` is "internal".
 * Each export is listed with its kind, signature and the first sentence of
 * its JSDoc, read with the TypeScript checker from the sources.
 *
 *   node tools/scripts/api-reference.ts           # write API_REFERENCE.md
 *   node tools/scripts/api-reference.ts --check   # exit 1 if it is out of date
 *
 * tests/integration/api-reference.spec.ts runs the check on every `pnpm test`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { listPackageDirs, readManifest, REPO_ROOT } from './workspace.ts';

export const API_REFERENCE_FILE = join(REPO_ROOT, 'API_REFERENCE.md');

interface Entry {
  readonly packageName: string;
  /** "." or a subpath such as "./testing". */
  readonly subpath: string;
  readonly file: string;
  readonly description: string;
  readonly stability: string | undefined;
}

interface PackageJson {
  name: string;
  description?: string;
  private?: boolean;
  exports?: Record<string, unknown>;
  lipi?: { stability?: string };
}

const PUBLIC_SUBPATHS = new Set(['.', './testing']);

/** Public entry points of every published package, in package order. */
export function publicEntries(): Entry[] {
  const entries: Entry[] = [];
  for (const dir of listPackageDirs()) {
    const manifest = readManifest(dir) as unknown as PackageJson;
    if (manifest.private === true || manifest.lipi?.stability === 'internal') continue;
    for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
      if (!PUBLIC_SUBPATHS.has(subpath)) continue;
      const source = (target as Record<string, string>)['@lipi-js/source'];
      if (source === undefined) continue;
      entries.push({
        packageName: manifest.name,
        subpath,
        file: join(dir, source),
        description: manifest.description ?? '',
        stability: manifest.lipi?.stability,
      });
    }
  }
  return entries;
}

function kindOf(declaration: ts.Declaration): string {
  if (ts.isClassDeclaration(declaration)) return 'class';
  if (ts.isInterfaceDeclaration(declaration)) return 'interface';
  if (ts.isTypeAliasDeclaration(declaration)) return 'type';
  if (ts.isFunctionDeclaration(declaration)) return 'function';
  if (ts.isEnumDeclaration(declaration)) return 'enum';
  if (ts.isVariableDeclaration(declaration)) return 'const';
  return ts.SyntaxKind[declaration.kind];
}

/** The first sentence of a JSDoc comment, on one line. */
function summaryOf(symbol: ts.Symbol, checker: ts.TypeChecker): string {
  const text = ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim();
  if (text === '') return '';
  const paragraph = text.split(/\n\s*\n/)[0] ?? '';
  const oneLine = paragraph.replace(/\s+/g, ' ');
  // The first sentence ends at '.', '!' or '?' before a capital, a code span or
  // the end, but not after abbreviations such as "e.g." or "i.e.".
  const end = /[.!?](?=\s+[A-Z`(]|$)/g;
  for (let m = end.exec(oneLine); m !== null; m = end.exec(oneLine)) {
    const before = oneLine.slice(0, m.index + 1);
    if (/\b(?:e\.g|i\.e|etc|vs)\.$/.test(before)) continue;
    return before;
  }
  return oneLine;
}

const FORMAT: ts.TypeFormatFlags =
  ts.TypeFormatFlags.WriteArrowStyleSignature |
  ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope |
  ts.TypeFormatFlags.NoTypeReduction;

function signatureOf(
  name: string,
  symbol: ts.Symbol,
  declaration: ts.Declaration,
  checker: ts.TypeChecker,
): string {
  const kind = kindOf(declaration);
  if (kind === 'function') {
    const type = checker.getTypeOfSymbolAtLocation(symbol, declaration);
    const signatures = type.getCallSignatures();
    const first = signatures[0];
    if (first === undefined) return name;
    const more = signatures.length > 1 ? ` (+${signatures.length - 1} overloads)` : '';
    return `${name}${checker.signatureToString(first, declaration, FORMAT)}${more}`;
  }
  if (kind === 'const') {
    const type = checker.getTypeOfSymbolAtLocation(symbol, declaration);
    return `${name}: ${checker.typeToString(type, declaration, FORMAT)}`;
  }
  if (kind === 'class' || kind === 'interface' || kind === 'type') {
    const params = (declaration as ts.ClassDeclaration).typeParameters;
    return params === undefined ? name : `${name}<${params.map((p) => p.name.text).join(', ')}>`;
  }
  return name;
}

const cell = (text: string): string => text.replaceAll('|', '\\|').replaceAll('\n', ' ');

/** The complete markdown of API_REFERENCE.md. */
export function generateApiReference(): string {
  const entries = publicEntries();
  const program = ts.createProgram(
    entries.map((e) => e.file),
    {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      customConditions: ['@lipi-js/source'],
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      types: ['node'],
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      allowImportingTsExtensions: true,
    },
  );
  const checker = program.getTypeChecker();

  const out: string[] = [
    '# API reference',
    '',
    '<!-- Generated by tools/scripts/api-reference.ts from the package sources. Do not edit by hand. -->',
    '',
    'Every public export of the published `@lipi-js/*` packages, with its signature and the first',
    'sentence of its documentation. Each package README explains how the pieces fit together.',
    '`/internal` entry points are used between LIPI packages and are not public API.',
    '',
    '**Stability:** _experimental_ means usable but may change in any release before it is marked',
    '_stable_; no package is stable yet. Packages marked _internal_ (the `@lipi-js/compiler-*` stages)',
    'are published only because `@lipi-js/compiler` needs them, and are not listed here.',
    '',
    '## Packages',
    '',
    '| Entry point | Stability | Description |',
    '| --- | --- | --- |',
  ];
  const anchor = (e: Entry): string =>
    `${e.packageName}${e.subpath === '.' ? '' : e.subpath.slice(1)}`
      .replace(/[@/]/g, '')
      .toLowerCase();
  const title = (e: Entry): string =>
    e.subpath === '.' ? e.packageName : `${e.packageName}${e.subpath.slice(1)}`;
  for (const e of entries) {
    out.push(
      `| [${title(e)}](#${anchor(e)}) | ${e.stability ?? '—'} | ${cell(e.subpath === '.' ? e.description : 'Testing utilities.')} |`,
    );
  }
  out.push('');

  for (const e of entries) {
    const sourceFile = program.getSourceFile(e.file);
    const moduleSymbol = sourceFile && checker.getSymbolAtLocation(sourceFile);
    if (moduleSymbol === undefined) throw new Error(`Cannot read the exports of ${e.file}`);
    const rows: string[][] = [];
    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
      const name = exported.getName();
      const symbol =
        exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      const declaration = symbol.declarations?.[0];
      if (declaration === undefined) continue;
      const kind =
        (symbol.flags & ts.SymbolFlags.Value) !== 0 &&
        (symbol.flags & ts.SymbolFlags.TypeAlias) !== 0
          ? 'const'
          : kindOf(declaration);
      rows.push([
        `\`${cell(signatureOf(name, symbol, declaration, checker))}\``,
        kind,
        cell(summaryOf(symbol, checker) || summaryOf(exported, checker) || '—'),
      ]);
    }
    rows.sort((a, b) => (a[0] as string).localeCompare(b[0] as string, 'en'));
    out.push(
      `## ${title(e)}`,
      '',
      `Source: [${relative(REPO_ROOT, e.file)}](${relative(REPO_ROOT, e.file)})`,
      '',
      '| Export | Kind | Summary |',
      '| --- | --- | --- |',
      ...rows.map((r) => `| ${r.join(' | ')} |`),
      '',
    );
  }
  return out.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const next = generateApiReference();
  if (process.argv.includes('--check')) {
    const current = readFileSync(API_REFERENCE_FILE, 'utf8');
    if (current !== next) {
      process.stderr.write(
        'API_REFERENCE.md is out of date: run node tools/scripts/api-reference.ts\n',
      );
      process.exit(1);
    }
  } else {
    writeFileSync(API_REFERENCE_FILE, next);
    process.stdout.write(`Wrote ${relative(process.cwd(), API_REFERENCE_FILE)}\n`);
  }
}

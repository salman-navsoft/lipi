/**
 * Generates docs/errors.md, the index of every LIPI error code, from the
 * error tables in the package READMEs and docs/template-grammar.md (the
 * single source of each description). Also reports codes that are thrown
 * but not documented, and documented codes that are no longer thrown.
 *
 *   node tools/scripts/error-reference.ts           # write docs/errors.md
 *   node tools/scripts/error-reference.ts --check   # exit 1 if out of date or incomplete
 *
 * tests/integration/error-reference.spec.ts runs the check on every `pnpm test`.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listPackageDirs, REPO_ROOT } from './workspace.ts';

export const ERROR_REFERENCE_FILE = join(REPO_ROOT, 'docs', 'errors.md');

const CODE = /LIPI-[A-Z]*\d{3,4}/g;

interface Family {
  readonly title: string;
  /** Does `code` belong to this family? */
  readonly test: (code: string) => boolean;
  readonly packages: string;
}

/** Families in display order. Numeric sub-ranges split shared prefixes. */
export const FAMILIES: readonly Family[] = [
  {
    title: 'Template syntax',
    test: (c) => /^LIPI-1\d{3}$/.test(c),
    packages: 'compiler-parser (10xx lexer, 11xx elements, 12xx blocks, 13xx expressions)',
  },
  {
    title: 'Template analysis',
    test: (c) => /^LIPI-2\d{3}$/.test(c),
    packages: 'compiler-analysis; 2020–2021 compiler (component metadata, files)',
  },
  { title: 'Code generation', test: (c) => /^LIPI-3\d{3}$/.test(c), packages: 'compiler-codegen' },
  {
    title: 'Components, directives and pipes',
    test: (c) => /^LIPI-C\d+$/.test(c),
    packages: 'core',
  },
  { title: 'Dependency injection', test: (c) => /^LIPI-DI\d+$/.test(c), packages: 'di' },
  { title: 'Reactivity', test: (c) => /^LIPI-R0\d\d$/.test(c), packages: 'reactivity (R0xx)' },
  { title: 'Rendering', test: (c) => /^LIPI-R1\d\d$/.test(c), packages: 'runtime (R1xx)' },
  { title: 'Hydration', test: (c) => /^LIPI-R2\d\d$/.test(c), packages: 'hydration (R2xx)' },
  { title: 'Security', test: (c) => /^LIPI-R3\d\d$/.test(c), packages: 'runtime and core (R3xx)' },
  { title: 'Router', test: (c) => /^LIPI-RT\d+$/.test(c), packages: 'router' },
  { title: 'Forms', test: (c) => /^LIPI-F\d+$/.test(c), packages: 'forms' },
  {
    title: 'HTTP',
    test: (c) => /^LIPI-H\d+$/.test(c),
    packages: 'http (H0xx client, H1xx testing)',
  },
  { title: 'Bootstrap', test: (c) => /^LIPI-P0\d\d$/.test(c), packages: 'platform-browser (P0xx)' },
  { title: 'Pipes', test: (c) => /^LIPI-P1\d\d$/.test(c), packages: 'common (P1xx)' },
  {
    title: 'Server rendering',
    test: (c) => /^LIPI-S\d+$/.test(c),
    packages: 'platform-server (S00x DOM, S01x rendering), ssr (S02x)',
  },
  { title: 'i18n', test: (c) => /^LIPI-I\d+$/.test(c), packages: 'i18n' },
  { title: 'Testing', test: (c) => /^LIPI-T\d+$/.test(c), packages: 'testing' },
];

/** Codes that were removed; they must not be thrown again or reused. */
export const RETIRED: readonly string[] = ['LIPI-C006', 'LIPI-C007'];

interface Documented {
  readonly code: string;
  readonly description: string;
  readonly file: string;
}

/** Every distinct code in package sources (tests excluded). */
export function thrownCodes(): Set<string> {
  const codes = new Set<string>();
  for (const dir of listPackageDirs()) {
    const src = join(dir, 'src');
    for (const name of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
      if (!name.endsWith('.ts') || /\.(spec|bench)\.ts$/.test(name)) continue;
      for (const match of readFileSync(join(src, name), 'utf8').matchAll(CODE)) codes.add(match[0]);
    }
  }
  return codes;
}

/** Rows `| LIPI-XXX | description |` (code optionally in backticks) of the error tables. */
export function documentedCodes(): Documented[] {
  const files = [
    ...listPackageDirs().map((dir) => join(dir, 'README.md')),
    join(REPO_ROOT, 'docs', 'template-grammar.md'),
  ];
  const rows: Documented[] = [];
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n')) {
      const m = /^\|\s*`?(LIPI-[A-Z]*\d{3,4})`?\s*\|(.*)\|\s*$/.exec(line);
      if (m === null) continue;
      const description = (m[2] ?? '').split(/(?<!\\)\|/)[0]?.trim() ?? '';
      rows.push({ code: m[1] as string, description, file: relative(REPO_ROOT, file) });
    }
  }
  return rows;
}

export interface ErrorReferenceCheck {
  readonly markdown: string;
  /** Thrown in the sources but not in any error table. */
  readonly undocumented: string[];
  /** In an error table but never thrown. */
  readonly stale: string[];
  /** Codes that fit no family. */
  readonly unclassified: string[];
  /** Retired codes that are thrown or documented again. */
  readonly reused: string[];
}

const sortCodes = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

export function generateErrorReference(): ErrorReferenceCheck {
  const thrown = thrownCodes();
  const documented = documentedCodes();
  const byCode = new Map<string, Documented>();
  for (const row of documented) if (!byCode.has(row.code)) byCode.set(row.code, row);

  const out: string[] = [
    '# Error reference',
    '',
    '<!-- Generated by tools/scripts/error-reference.ts from the error tables in the package READMEs',
    'and docs/template-grammar.md. Edit those tables, then regenerate. -->',
    '',
    'Every LIPI error message starts with its code, for example',
    '`LIPI-DI001: No provider for UserService`. Compiler errors are printed as',
    '`file:line:col - error LIPI-2001: …` with a hint line. Codes are stable: a code keeps',
    'its meaning, and retired codes are not reused.',
    '',
    '| Family | Codes | Package |',
    '| --- | --- | --- |',
  ];
  const all = [...new Set([...thrown, ...byCode.keys()])].sort(sortCodes);
  for (const family of FAMILIES) {
    const codes = all.filter(family.test);
    if (codes.length === 0) continue;
    const anchor = family.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    out.push(
      `| [${family.title}](#${anchor}) | ${codes[0]} … ${codes.at(-1)} | ${family.packages} |`,
    );
  }
  out.push('', `Retired codes (never reused): ${RETIRED.join(', ')}.`, '');
  for (const family of FAMILIES) {
    const codes = all.filter((c) => family.test(c) && thrown.has(c));
    if (codes.length === 0) continue;
    out.push(`## ${family.title}`, '', '| Code | Meaning | Details |', '| --- | --- | --- |');
    for (const code of codes) {
      const row = byCode.get(code);
      out.push(
        row === undefined
          ? `| ${code} | — | — |`
          : `| ${code} | ${row.description} | [${row.file}](../${row.file}) |`,
      );
    }
    out.push('');
  }
  return {
    markdown: out.join('\n'),
    undocumented: [...thrown].filter((c) => !byCode.has(c)).sort(sortCodes),
    stale: [...byCode.keys()].filter((c) => !thrown.has(c)).sort(sortCodes),
    unclassified: all.filter((c) => !FAMILIES.some((f) => f.test(c))),
    reused: RETIRED.filter((c) => thrown.has(c) || byCode.has(c)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = generateErrorReference();
  const problems = [
    ...result.undocumented.map((c) => `${c} is thrown but has no row in an error table`),
    ...result.stale.map((c) => `${c} is documented but never thrown`),
    ...result.unclassified.map((c) => `${c} belongs to no family in FAMILIES`),
    ...result.reused.map((c) => `${c} is retired and must not be reused`),
  ];
  for (const p of problems) process.stderr.write(`${p}\n`);
  if (process.argv.includes('--check')) {
    const current = readFileSync(ERROR_REFERENCE_FILE, 'utf8');
    if (current !== result.markdown) process.stderr.write('docs/errors.md is out of date.\n');
    process.exit(problems.length > 0 || current !== result.markdown ? 1 : 0);
  }
  writeFileSync(ERROR_REFERENCE_FILE, result.markdown);
  process.stdout.write(`Wrote ${relative(process.cwd(), ERROR_REFERENCE_FILE)}\n`);
}

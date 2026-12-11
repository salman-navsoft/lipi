/**
 * The LIPI language service: template diagnostics, hover, go-to-definition
 * and completion for one TypeScript project (one tsconfig.json).
 *
 * It keeps the type-check blocks of every component up to date with the
 * editor's unsaved text and asks a TypeScript language service about the
 * generated code, mapping positions between templates and blocks
 * (ADR-035). Plain TypeScript code is left to the editor's own TypeScript
 * support: only templates and LIPI's own errors are reported here.
 */
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import ts from 'typescript';
import type { CompilerDiagnostic, CompilerHost } from '@lipi-js/compiler';
import { readPackageMetadataFile, TEMPLATE_TYPE_ERROR } from '@lipi-js/compiler';
import {
  analyzeFile,
  augmentFile,
  bestMapping,
  generatedOffset,
  IGNORED_IN_BLOCKS,
  originalOffset,
  readable,
  type AnalyzedComponent,
  type AugmentedFile,
  type InsertedBlock,
} from '@lipi-js/compiler/internal';

/** Options for `LanguageService`. */
export interface LanguageServiceOptions {
  /** Path of the project's `tsconfig.json`. */
  readonly project: string;
}

/** A problem in a file, with offsets into that file. */
export interface ServiceDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly severity: 'error' | 'warning';
  readonly start: number;
  readonly end: number;
}

/** Hover information: the type or signature at a position. */
export interface HoverInfo {
  /** TypeScript's description, e.g. `(property) AppComponent.title: string`. */
  readonly text: string;
  /** Documentation comment of the symbol, if any. */
  readonly documentation: string;
  readonly start: number;
  readonly end: number;
}

/** Where a symbol is declared. */
export interface DefinitionLocation {
  readonly fileName: string;
  readonly start: number;
  readonly end: number;
}

/** A completion suggestion. */
export interface CompletionItem {
  readonly name: string;
  /** TypeScript's element kind: `property`, `method`, `const`, … */
  readonly kind: string;
}

/** A position in a template, resolved to the type-check block it belongs to. */
interface TemplateLocation {
  readonly file: AugmentedFile;
  readonly block: InsertedBlock;
  /** Offset within the template text. */
  readonly offset: number;
}

/** Inserted at the cursor to complete expressions that don't parse yet. */
const PLACEHOLDER = '__lipiCompletion';

function readDisk(fileName: string): string | null {
  try {
    return readFileSync(fileName, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Language features for LIPI templates in one project. Call `setDocument()`
 * with the editor's text of open files; queries use offsets into a file
 * (a `.html` template or the `.ts` file of an inline template).
 */
export class LanguageService {
  private readonly project: string;
  private readonly config: ts.ParsedCommandLine;
  private readonly documents = new Map<string, string>();
  private readonly scripts = new Map<string, { text: string; version: number }>();
  private readonly service: ts.LanguageService;
  private augmented = new Map<string, AugmentedFile>();
  private compilerDiagnostics: CompilerDiagnostic[] = [];
  /** Components by their template source, to place compiler errors of inline templates. */
  private components = new Map<object, { fileName: string; component: AnalyzedComponent }>();
  private dirty = true;

  constructor(options: LanguageServiceOptions) {
    this.project = options.project;
    let error: ts.Diagnostic | undefined;
    const config = ts.getParsedCommandLineOfConfigFile(
      options.project,
      {},
      {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: (d) => {
          error = d;
        },
      },
    );
    if (config === undefined) {
      throw new Error(
        `Can't read ${options.project}: ${error ? ts.flattenDiagnosticMessageText(error.messageText, '\n') : 'unknown error'}`,
      );
    }
    this.config = config;
    const host: ts.LanguageServiceHost = {
      getCompilationSettings: () => this.config.options,
      getScriptFileNames: () => this.config.fileNames,
      getProjectReferences: () => this.config.projectReferences,
      getScriptVersion: (fileName) => String(this.script(fileName)?.version ?? 0),
      getScriptSnapshot: (fileName) => {
        const script = this.script(fileName);
        return script ? ts.ScriptSnapshot.fromString(script.text) : undefined;
      },
      getCurrentDirectory: () => dirname(this.project),
      getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
      fileExists: (fileName) => this.documents.has(fileName) || ts.sys.fileExists(fileName),
      readFile: (fileName) => this.script(fileName)?.text,
      readDirectory: (...args) => ts.sys.readDirectory(...args),
      directoryExists: (dir) => ts.sys.directoryExists(dir),
      getDirectories: (dir) => ts.sys.getDirectories(dir),
    };
    this.service = ts.createLanguageService(host, ts.createDocumentRegistry());
  }

  /** The tsconfig.json this service was created for. */
  get projectFile(): string {
    return this.project;
  }

  /** Whether `fileName` belongs to this project (a source file or a component template). */
  owns(fileName: string): boolean {
    this.refresh();
    if (this.config.fileNames.includes(fileName)) return true;
    for (const file of this.augmented.values()) {
      if (file.blocks.some((b) => b.templateFile === fileName)) return true;
    }
    return false;
  }

  /** Sets the editor's text for a file, or `null` to go back to the file on disk. */
  setDocument(fileName: string, text: string | null): void {
    if (text === null) this.documents.delete(fileName);
    else this.documents.set(fileName, text);
    this.dirty = true;
  }

  /** LIPI's errors in a template or component file: template type errors and compiler errors. */
  diagnostics(fileName: string): ServiceDiagnostic[] {
    this.refresh();
    const out: ServiceDiagnostic[] = [];
    const seen = new Set<string>();
    const push = (d: ServiceDiagnostic): void => {
      const key = `${String(d.start)}:${String(d.end)}:${d.code}:${d.message}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(d);
    };

    for (const d of this.compilerDiagnostics) {
      const placed = this.place(d);
      if (placed?.fileName === fileName) {
        push({
          code: d.code,
          message: d.message,
          severity: d.severity === 'error' ? 'error' : 'warning',
          start: placed.start,
          end: placed.end,
        });
      }
    }

    for (const file of this.augmented.values()) {
      const blocks = file.blocks.filter(
        (b) => b.templateFile === fileName && b.templateOffset !== null,
      );
      if (blocks.length === 0) continue;
      const all = [
        ...this.service.getSyntacticDiagnostics(file.fileName),
        ...this.service.getSemanticDiagnostics(file.fileName),
      ];
      for (const d of all) {
        if (IGNORED_IN_BLOCKS.has(d.code) || d.start === undefined) continue;
        const start = d.start;
        const block = blocks.find((b) => b.start <= start && start < b.end);
        if (block === undefined) continue;
        const span = bestMapping(
          block.maps,
          start - block.start,
          start + (d.length ?? 0) - block.start,
        );
        if (span === null) continue;
        const base = block.templateOffset ?? 0;
        push({
          code: TEMPLATE_TYPE_ERROR,
          message: `${readable(ts.flattenDiagnosticMessageText(d.messageText, '\n'), block.display)} (TS${String(d.code)})`,
          severity: d.category === ts.DiagnosticCategory.Error ? 'error' : 'warning',
          start: base + span.start,
          end: base + span.end,
        });
      }
    }
    return out.sort((a, b) => a.start - b.start);
  }

  /** The type of the template expression at `offset`, or null outside expressions. */
  hover(fileName: string, offset: number): HoverInfo | null {
    const at = this.locate(fileName, offset);
    if (at === null) return null;
    const generated = generatedOffset(at.block, at.offset);
    if (generated === null) return null;
    const info = this.service.getQuickInfoAtPosition(at.file.fileName, generated);
    if (info === undefined) return null;
    const text = readable(ts.displayPartsToString(info.displayParts), at.block.display);
    if (text.includes('ɵ')) return null; // a generated helper, not something the user wrote
    const span = bestMapping(
      at.block.maps,
      info.textSpan.start - at.block.start,
      info.textSpan.start + info.textSpan.length - at.block.start,
    ) ?? { start: at.offset, end: at.offset };
    const base = at.block.templateOffset ?? 0;
    return {
      text,
      documentation: ts.displayPartsToString(info.documentation),
      start: base + span.start,
      end: base + span.end,
    };
  }

  /** Where the symbol at `offset` in a template is declared. */
  definition(fileName: string, offset: number): DefinitionLocation[] {
    const at = this.locate(fileName, offset);
    if (at === null) return [];
    const generated = generatedOffset(at.block, at.offset);
    if (generated === null) return [];
    const definitions = this.service.getDefinitionAtPosition(at.file.fileName, generated) ?? [];
    const out: DefinitionLocation[] = [];
    for (const d of definitions) {
      const start = d.textSpan.start;
      const end = start + d.textSpan.length;
      const file = this.augmented.get(d.fileName);
      if (file === undefined) {
        out.push({ fileName: d.fileName, start, end });
        continue;
      }
      const block = file.blocks.find((b) => b.start <= start && start < b.end);
      if (block !== undefined) {
        // A template local (`@let`, `@for` item, reference): its declaration in the template.
        const span = bestMapping(block.maps, start - block.start, end - block.start);
        if (span !== null && block.templateOffset !== null) {
          out.push({
            fileName: block.templateFile,
            start: block.templateOffset + span.start,
            end: block.templateOffset + span.end,
          });
        }
        continue;
      }
      if (file.insertions.some(([s, e]) => s <= start && start < e)) continue; // helpers
      out.push({
        fileName: d.fileName,
        start: originalOffset(file, start),
        end: originalOffset(file, end),
      });
    }
    return out;
  }

  /** Completions for the template expression at `offset`. */
  completions(fileName: string, offset: number): CompletionItem[] {
    const text = this.text(fileName);
    if (text === null) return [];
    // An unfinished expression (`user.`, or nothing yet) doesn't parse:
    // complete a placeholder name inserted at the cursor instead.
    const afterDot = /\??\.\s*$/.test(text.slice(Math.max(0, offset - 8), offset));
    if (!afterDot && !this.atEmptyExpression(fileName, offset)) {
      return this.completionsAt(fileName, offset);
    }
    const open = this.documents.get(fileName) ?? null;
    this.setDocument(fileName, `${text.slice(0, offset)}${PLACEHOLDER}${text.slice(offset)}`);
    try {
      return this.completionsAt(fileName, offset);
    } finally {
      this.setDocument(fileName, open);
    }
  }

  /** Whether `offset` is in an expression that didn't parse (generated as `undefined`). */
  private atEmptyExpression(fileName: string, offset: number): boolean {
    const at = this.locate(fileName, offset);
    if (at === null) return false;
    const generated = generatedOffset(at.block, at.offset);
    return (
      generated !== null &&
      at.file.text.startsWith('undefined', generated) &&
      !at.block.template.text.startsWith('undefined', at.offset)
    );
  }

  private completionsAt(fileName: string, offset: number): CompletionItem[] {
    const at = this.locate(fileName, offset);
    if (at === null) return [];
    const generated = generatedOffset(at.block, at.offset);
    if (generated === null) return [];
    const result = this.service.getCompletionsAtPosition(at.file.fileName, generated, {});
    if (result === undefined) return [];
    const out: CompletionItem[] = [];
    const seen = new Set<string>();
    for (const entry of result.entries) {
      let name = entry.name;
      if (name === PLACEHOLDER) continue;
      if (name.startsWith('ɵ')) {
        // Template locals have generated names; show what the template calls them.
        const display = at.block.display.get(name);
        if (display === undefined) continue;
        name = display;
      }
      if (seen.has(name)) continue;
      seen.add(name);
      out.push({ name, kind: entry.kind });
    }
    return out;
  }

  // ---- Internals -------------------------------------------------------------

  private text(fileName: string): string | null {
    return this.documents.get(fileName) ?? readDisk(fileName);
  }

  /** The text TypeScript sees for a file: its type-check blocks inserted, if any. */
  private script(fileName: string): { text: string; version: number } | undefined {
    this.refresh();
    const existing = this.scripts.get(fileName);
    if (existing !== undefined) return existing;
    const text = this.text(fileName);
    if (text === null) return undefined;
    const script = { text, version: 1 };
    this.scripts.set(fileName, script);
    return script;
  }

  private setScript(fileName: string, text: string): void {
    const existing = this.scripts.get(fileName);
    if (existing === undefined) this.scripts.set(fileName, { text, version: 1 });
    else if (existing.text !== text)
      this.scripts.set(fileName, { text, version: existing.version + 1 });
  }

  /** Re-analyzes every component after a change (scopes depend on other files). */
  private refresh(): void {
    if (!this.dirty) return;
    this.dirty = false;
    const host: CompilerHost = {
      readFile: (fileName) => this.text(fileName),
      readPackageMetadata: readPackageMetadataFile,
    };
    const augmented = new Map<string, AugmentedFile>();
    const diagnostics: CompilerDiagnostic[] = [];
    const components = new Map<object, { fileName: string; component: AnalyzedComponent }>();
    for (const fileName of this.config.fileNames) {
      if (fileName.endsWith('.d.ts')) continue;
      const text = this.text(fileName);
      if (text === null) continue;
      if (text.includes('Component')) {
        const analyzed = analyzeFile(text, fileName, host);
        diagnostics.push(...analyzed.diagnostics);
        for (const component of analyzed.components) {
          components.set(component.templateSource, { fileName, component });
        }
        const file = augmentFile(fileName, text, analyzed.components);
        if (file !== null) {
          augmented.set(fileName, file);
          this.setScript(fileName, file.text);
          continue;
        }
      }
      this.setScript(fileName, text);
    }
    this.augmented = augmented;
    this.compilerDiagnostics = diagnostics;
    this.components = components;
  }

  /** The file and offsets a compiler diagnostic belongs to. */
  private place(d: CompilerDiagnostic): { fileName: string; start: number; end: number } | null {
    const owner = this.components.get(d.source);
    if (owner === undefined) {
      // A TypeScript file or a template file: offsets are file offsets.
      return { fileName: d.source.url, start: d.span.start, end: d.span.end };
    }
    const template = owner.component.decl.template;
    if (template?.kind !== 'inline') {
      return { fileName: d.source.url, start: d.span.start, end: d.span.end };
    }
    if (template.start === null) {
      const at = owner.component.decl.decorator.getStart();
      return { fileName: owner.fileName, start: at, end: owner.component.decl.decorator.getEnd() };
    }
    return {
      fileName: owner.fileName,
      start: template.start + d.span.start,
      end: template.start + d.span.end,
    };
  }

  /** The type-check block whose template contains `offset` of `fileName`. */
  private locate(fileName: string, offset: number): TemplateLocation | null {
    this.refresh();
    for (const file of this.augmented.values()) {
      for (const block of file.blocks) {
        if (block.templateFile !== fileName || block.templateOffset === null) continue;
        const local = offset - block.templateOffset;
        if (local >= 0 && local <= block.template.text.length) {
          return { file, block, offset: local };
        }
      }
    }
    return null;
  }
}

/** Loading the project's Vite and normalizing build output. */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

/** The parts of Vite the CLI uses. */
export interface ViteApi {
  build(config: Record<string, unknown>): Promise<unknown>;
  createServer(config: Record<string, unknown>): Promise<{
    listen(): Promise<unknown>;
    printUrls(): void;
    close(): Promise<void>;
    resolvedUrls: { local: string[]; network: string[] } | null;
  }>;
  version: string;
}

/** The project's own Vite if installed there, otherwise the CLI's peer dependency. */
export async function importVite(root: string): Promise<ViteApi> {
  const manifest = join(root, 'package.json');
  if (existsSync(manifest)) {
    try {
      const resolved = createRequire(manifest).resolve('vite');
      return (await import(pathToFileURL(resolved).href)) as ViteApi;
    } catch {
      // Not installed in the project: fall through.
    }
  }
  try {
    return await import('vite');
  } catch {
    throw new Error(`Vite is not installed. Add it to the project: npm install --save-dev vite`);
  }
}

export interface OutputFile {
  readonly fileName: string;
  readonly kind: 'script' | 'style' | 'other';
  /** Chunk name (scripts) or asset name. */
  readonly name: string;
  readonly raw: number;
  readonly gzip: number;
  readonly isEntry: boolean;
  readonly isDynamicEntry: boolean;
  /** Static imports (file names). */
  readonly imports: readonly string[];
  /** CSS files imported by this chunk. */
  readonly css: readonly string[];
  /** Module id → rendered bytes (scripts only). */
  readonly modules: Readonly<Record<string, number>>;
}

interface RawChunk {
  type: 'chunk';
  fileName: string;
  name: string;
  code: string;
  isEntry: boolean;
  isDynamicEntry: boolean;
  imports: string[];
  modules?: Record<string, { renderedLength: number }>;
  viteMetadata?: { importedCss?: Set<string> };
}
interface RawAsset {
  type: 'asset';
  fileName: string;
  name?: string;
  names?: string[];
  source: string | Uint8Array;
}

/** Flattens Vite's build result (one or several outputs) into files. */
export function outputFiles(result: unknown): OutputFile[] {
  const outputs = (Array.isArray(result) ? result : [result]) as {
    output?: (RawChunk | RawAsset)[];
  }[];
  const files: OutputFile[] = [];
  for (const out of outputs) {
    for (const item of out.output ?? []) {
      const bytes = item.type === 'chunk' ? Buffer.from(item.code) : Buffer.from(item.source);
      const kind =
        item.fileName.endsWith('.js') || item.fileName.endsWith('.mjs')
          ? 'script'
          : item.fileName.endsWith('.css')
            ? 'style'
            : 'other';
      files.push({
        fileName: item.fileName,
        kind,
        name: item.type === 'chunk' ? item.name : (item.names?.[0] ?? item.name ?? item.fileName),
        raw: bytes.length,
        gzip: gzipSync(bytes, { level: 9 }).length,
        isEntry: item.type === 'chunk' && item.isEntry,
        isDynamicEntry: item.type === 'chunk' && item.isDynamicEntry,
        imports: item.type === 'chunk' ? item.imports : [],
        css: item.type === 'chunk' ? [...(item.viteMetadata?.importedCss ?? [])] : [],
        modules:
          item.type === 'chunk'
            ? Object.fromEntries(
                Object.entries(item.modules ?? {}).map(([id, m]) => [id, m.renderedLength]),
              )
            : {},
      });
    }
  }
  return files;
}

/** Files loaded on first page load: entry chunks, their static imports, and their CSS. */
export function initialFiles(files: readonly OutputFile[]): OutputFile[] {
  const byName = new Map(files.map((f) => [f.fileName, f]));
  const seen = new Set<string>();
  const visit = (name: string): void => {
    if (seen.has(name)) return;
    const file = byName.get(name);
    if (file === undefined) return;
    seen.add(name);
    for (const dep of [...file.imports, ...file.css]) visit(dep);
  };
  for (const f of files) if (f.isEntry) visit(f.fileName);
  return files.filter((f) => seen.has(f.fileName));
}

export function formatBytes(n: number): string {
  if (n < 1000) return `${String(n)} B`;
  if (n < 1000 ** 2) return `${(n / 1000).toFixed(2)} kB`;
  return `${(n / 1000 ** 2).toFixed(2)} MB`;
}

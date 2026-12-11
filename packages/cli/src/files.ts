/** Writing generated files, with dry runs and no silent overwrites. */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';

export interface FileToWrite {
  /** Absolute path. */
  readonly path: string;
  readonly content: string;
}

export interface WriteOptions {
  readonly dryRun?: boolean;
  /** Overwrite existing files. Without it, any existing file aborts the whole write. */
  readonly force?: boolean;
  /** Paths are printed relative to this directory. */
  readonly base: string;
  readonly log: (line: string) => void;
}

export function writeFiles(files: readonly FileToWrite[], options: WriteOptions): void {
  const existing = files.filter((f) => existsSync(f.path));
  if (existing.length > 0 && options.force !== true) {
    throw new Error(
      `These files already exist (use --force to overwrite):\n${existing.map((f) => `  ${relative(options.base, f.path)}`).join('\n')}`,
    );
  }
  for (const file of files) {
    const verb = existsSync(file.path) ? 'UPDATE' : 'CREATE';
    options.log(
      `${verb} ${relative(options.base, file.path)} (${String(Buffer.byteLength(file.content))} bytes)`,
    );
    if (options.dryRun === true) continue;
    mkdirSync(dirname(file.path), { recursive: true });
    writeFileSync(file.path, file.content);
  }
  if (options.dryRun === true) options.log('Dry run: nothing was written.');
}

/** What commands get from the CLI runner (replaceable in tests). */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, parse } from 'node:path';
import type { OptionSpecs, ParsedArgs } from './args.js';

/** Where CLI commands write their standard output (`out`) and error output (`err`). */
export interface CliIO {
  out(text: string): void;
  err(text: string): void;
}

/** Runs a program; resolves with its exit code. Output goes to the terminal. */
export type Exec = (command: string, args: readonly string[], cwd: string) => Promise<number>;

export type RegistryFetch = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface CliContext {
  readonly io: CliIO;
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly exec: Exec;
  /** Used by `lipi update` to ask the npm registry. */
  readonly fetch: RegistryFetch;
  /** Stops long-running commands (`serve`); defaults to SIGINT/SIGTERM. */
  readonly signal?: AbortSignal;
}

export interface Command {
  readonly name: string;
  readonly aliases?: readonly string[];
  readonly summary: string;
  readonly usage: string;
  readonly options: OptionSpecs;
  run(args: ParsedArgs, ctx: CliContext): Promise<number>;
}

export const defaultExec: Exec = (command, args, cwd) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { cwd, stdio: 'inherit', shell: false });
    child.on('error', reject);
    child.on('close', (code) => {
      resolve(code ?? 1);
    });
  });

/** The nearest directory at or above `start` with a package.json. */
export function findProjectRoot(start: string): string {
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    if (dir === parse(dir).root) {
      throw new Error(
        `No package.json found in ${start} or its parents. Run this inside a LIPI project.`,
      );
    }
  }
}

export interface PackageManifest {
  name?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

export function readManifest(root: string): PackageManifest {
  return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as PackageManifest;
}

/** Path of a binary from a package installed in the project (e.g. vitest's `vitest`). */
export function resolveBin(root: string, pkg: string, bin: string): string {
  let manifestPath: string;
  let manifest: { bin?: string | Record<string, string> };
  try {
    manifestPath = createRequire(join(root, 'package.json')).resolve(`${pkg}/package.json`);
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as typeof manifest;
  } catch {
    // Not resolvable, or resolved from a stale cache to a removed install.
    throw new Error(
      `'${pkg}' is not installed in this project. Install it: npm install --save-dev ${pkg}`,
    );
  }
  const rel = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[bin];
  if (rel === undefined) throw new Error(`'${pkg}' has no '${bin}' binary.`);
  return join(dirname(manifestPath), rel);
}

/** Resolves when `signal` aborts, or on SIGINT/SIGTERM. */
export function untilStopped(signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    if (signal) {
      if (signal.aborted) resolve();
      else
        signal.addEventListener(
          'abort',
          () => {
            resolve();
          },
          { once: true },
        );
      return;
    }
    const stop = (): void => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      resolve();
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  });
}

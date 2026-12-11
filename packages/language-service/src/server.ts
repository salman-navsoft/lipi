/**
 * A Language Server Protocol server for LIPI templates, over any pair of
 * streams (stdio in `lipi-language-server`). Implements the subset editors
 * need: full document sync, diagnostics, hover, definition and completion.
 *
 * One `LanguageService` is created per tsconfig.json, found by walking up
 * from each opened file.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join, parse } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LanguageService } from './service.js';
import { VERSION } from './version.js';

/** LSP `Position`: zero-based line and UTF-16 character. */
export interface Position {
  readonly line: number;
  readonly character: number;
}

/** LSP `Range`. */
export interface Range {
  readonly start: Position;
  readonly end: Position;
}

interface Message {
  readonly jsonrpc: '2.0';
  readonly id?: number | string | null;
  readonly method?: string;
  readonly params?: unknown;
}

/** Offsets ↔ LSP positions for one text. */
export class LineMap {
  private readonly starts: number[] = [0];
  private readonly text: string;

  constructor(text: string) {
    this.text = text;
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 10) this.starts.push(i + 1);
    }
  }

  position(offset: number): Position {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((this.starts[mid] ?? 0) <= offset) low = mid;
      else high = mid - 1;
    }
    return { line: low, character: offset - (this.starts[low] ?? 0) };
  }

  offset(position: Position): number {
    const start = this.starts[position.line] ?? this.text.length;
    const next = this.starts[position.line + 1] ?? this.text.length + 1;
    return Math.min(start + position.character, next - 1, this.text.length);
  }

  range(start: number, end: number): Range {
    return { start: this.position(start), end: this.position(end) };
  }
}

/** LSP `CompletionItemKind` for TypeScript element kinds. */
const COMPLETION_KINDS: Readonly<Record<string, number>> = {
  method: 2,
  function: 3,
  constructor: 4,
  property: 10,
  getter: 10,
  setter: 10,
  var: 6,
  let: 6,
  const: 6,
  'local var': 6,
  parameter: 6,
  class: 7,
  interface: 8,
  module: 9,
  enum: 13,
  keyword: 14,
  'enum member': 20,
  type: 25,
};

/** The nearest tsconfig.json at or above the file's directory. */
function findProject(fileName: string): string | null {
  for (let dir = dirname(fileName); ; dir = dirname(dir)) {
    const candidate = join(dir, 'tsconfig.json');
    if (existsSync(candidate)) return candidate;
    if (dir === parse(dir).root) return null;
  }
}

class Server {
  private readonly services = new Map<string, LanguageService | null>();
  private readonly open = new Map<string, string>();
  private shutdownRequested = false;
  private readonly send: (message: object) => void;
  private readonly onExit: (code: number) => void;

  constructor(send: (message: object) => void, onExit: (code: number) => void) {
    this.send = send;
    this.onExit = onExit;
  }

  handle(message: Message): void {
    const { method, id } = message;
    if (method === undefined) return; // a response to us: we send no requests
    const isRequest = id !== undefined && id !== null;
    try {
      const result = this.dispatch(method, message.params);
      if (isRequest) {
        if (result === NOT_FOUND) {
          this.send({
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Method not found: ${method}` },
          });
        } else {
          this.send({ jsonrpc: '2.0', id, result: result ?? null });
        }
      }
    } catch (error) {
      if (isRequest) {
        this.send({
          jsonrpc: '2.0',
          id,
          error: { code: -32603, message: error instanceof Error ? error.message : String(error) },
        });
      } else {
        this.log(error instanceof Error ? error.message : String(error));
      }
    }
  }

  private dispatch(method: string, params: unknown): unknown {
    const p = params as Record<string, unknown> | undefined;
    switch (method) {
      case 'initialize':
        return {
          capabilities: {
            textDocumentSync: 1, // full
            hoverProvider: true,
            definitionProvider: true,
            completionProvider: { triggerCharacters: ['.'] },
          },
          serverInfo: { name: 'lipi-language-server', version: VERSION },
        };
      case 'initialized':
      case '$/cancelRequest':
      case '$/setTrace':
      case 'workspace/didChangeConfiguration':
        return null;
      case 'shutdown':
        this.shutdownRequested = true;
        return null;
      case 'exit':
        this.onExit(this.shutdownRequested ? 0 : 1);
        return null;
      case 'textDocument/didOpen': {
        const doc = p?.['textDocument'] as { uri: string; text: string };
        this.update(doc.uri, doc.text);
        return null;
      }
      case 'textDocument/didChange': {
        const doc = p?.['textDocument'] as { uri: string };
        const changes = p?.['contentChanges'] as { text: string }[];
        const last = changes[changes.length - 1];
        if (last !== undefined) this.update(doc.uri, last.text);
        return null;
      }
      case 'textDocument/didClose': {
        const doc = p?.['textDocument'] as { uri: string };
        this.update(doc.uri, null);
        return null;
      }
      case 'textDocument/didSave':
        return null;
      case 'textDocument/hover':
        return this.withPosition(p, (service, fileName, offset, lines) => {
          const info = service.hover(fileName, offset);
          if (info === null) return null;
          const value = ['```ts', info.text, '```', info.documentation].filter(Boolean).join('\n');
          return {
            contents: { kind: 'markdown', value },
            range: lines.range(info.start, info.end),
          };
        });
      case 'textDocument/definition':
        return this.withPosition(p, (service, fileName, offset) =>
          service.definition(fileName, offset).map((d) => {
            const text = this.open.get(d.fileName) ?? readFileSync(d.fileName, 'utf8');
            return {
              uri: pathToFileURL(d.fileName).href,
              range: new LineMap(text).range(d.start, d.end),
            };
          }),
        );
      case 'textDocument/completion':
        return this.withPosition(p, (service, fileName, offset) =>
          service.completions(fileName, offset).map((c) => ({
            label: c.name,
            kind: COMPLETION_KINDS[c.kind] ?? 1,
          })),
        );
      default:
        return NOT_FOUND;
    }
  }

  private withPosition(
    params: Record<string, unknown> | undefined,
    fn: (service: LanguageService, fileName: string, offset: number, lines: LineMap) => unknown,
  ): unknown {
    const doc = params?.['textDocument'] as { uri: string };
    const position = params?.['position'] as Position;
    const fileName = fileURLToPath(doc.uri);
    const service = this.serviceFor(fileName);
    const text = this.open.get(fileName) ?? readFileSync(fileName, 'utf8');
    if (service === null) return null;
    const lines = new LineMap(text);
    return fn(service, fileName, lines.offset(position), lines);
  }

  private serviceFor(fileName: string): LanguageService | null {
    const project = findProject(fileName);
    if (project === null) return null;
    if (!this.services.has(project)) {
      try {
        this.services.set(project, new LanguageService({ project }));
      } catch (error) {
        this.log(error instanceof Error ? error.message : String(error));
        this.services.set(project, null);
      }
    }
    const service = this.services.get(project) ?? null;
    return service?.owns(fileName) === true ? service : null;
  }

  private update(uri: string, text: string | null): void {
    const fileName = fileURLToPath(uri);
    if (!['.ts', '.html'].includes(extname(fileName))) return;
    if (text === null) this.open.delete(fileName);
    else this.open.set(fileName, text);
    const project = findProject(fileName);
    const service = project === null ? null : this.serviceFor(fileName);
    service?.setDocument(fileName, text);
    // A change can affect other files' templates (inputs, members): refresh all open ones.
    for (const [open, openText] of this.open) {
      const owner = this.serviceFor(open);
      if (owner === null) continue;
      const lines = new LineMap(openText);
      this.send({
        jsonrpc: '2.0',
        method: 'textDocument/publishDiagnostics',
        params: {
          uri: pathToFileURL(open).href,
          diagnostics: owner.diagnostics(open).map((d) => ({
            range: lines.range(d.start, d.end),
            severity: d.severity === 'error' ? 1 : 2,
            code: d.code,
            source: 'lipi',
            message: d.message,
          })),
        },
      });
    }
    if (text === null) {
      this.send({
        jsonrpc: '2.0',
        method: 'textDocument/publishDiagnostics',
        params: { uri, diagnostics: [] },
      });
    }
  }

  private log(message: string): void {
    this.send({ jsonrpc: '2.0', method: 'window/logMessage', params: { type: 1, message } });
  }
}

const NOT_FOUND = Symbol('not found');

/** Options for `startServer()`. */
export interface ServerOptions {
  /** Called on the `exit` notification, with 0 after `shutdown`, else 1. */
  readonly onExit?: (code: number) => void;
}

/** Serves LSP over `input`/`output` (Content-Length framed JSON-RPC). */
export function startServer(input: Readable, output: Writable, options: ServerOptions = {}): void {
  const server = new Server(
    (message) => {
      const body = Buffer.from(JSON.stringify(message), 'utf8');
      output.write(`Content-Length: ${String(body.length)}\r\n\r\n`);
      output.write(body);
    },
    options.onExit ??
      ((code) => {
        process.exit(code);
      }),
  );
  let buffer = Buffer.alloc(0);
  input.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;
      const header = buffer.subarray(0, headerEnd).toString('ascii');
      const match = /Content-Length: *(\d+)/i.exec(header);
      if (match === null) {
        buffer = buffer.subarray(headerEnd + 4); // malformed: skip the header
        continue;
      }
      const length = Number(match[1]);
      const start = headerEnd + 4;
      if (buffer.length < start + length) return;
      const body = buffer.subarray(start, start + length).toString('utf8');
      buffer = buffer.subarray(start + length);
      let message: Message;
      try {
        message = JSON.parse(body) as Message;
      } catch {
        server.handle({ jsonrpc: '2.0', method: '$/invalid' });
        continue;
      }
      server.handle(message);
    }
  });
}

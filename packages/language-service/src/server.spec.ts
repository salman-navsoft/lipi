import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { PassThrough, type Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LineMap, startServer } from './server.js';

const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), '..');

let dir: string;
let html: string;
let uri: string;

interface Received {
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

/** Collects framed messages from `output`. */
function reader(output: Readable): { next(match: (m: Received) => boolean): Promise<Received> } {
  const queue: Received[] = [];
  const waiting: { match: (m: Received) => boolean; resolve: (m: Received) => void }[] = [];
  let buffer = '';
  output.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    for (;;) {
      const m = /^Content-Length: (\d+)\r\n\r\n/.exec(buffer);
      if (m === null) return;
      const start = m[0].length;
      const length = Number(m[1]);
      if (Buffer.byteLength(buffer.slice(start)) < length) return;
      const body = Buffer.from(buffer.slice(start)).subarray(0, length).toString('utf8');
      buffer = buffer.slice(start + body.length);
      const message = JSON.parse(body) as Received;
      const index = waiting.findIndex((w) => w.match(message));
      if (index === -1) queue.push(message);
      else waiting.splice(index, 1)[0]?.resolve(message);
    }
  });
  return {
    next(match) {
      const index = queue.findIndex(match);
      if (index !== -1) return Promise.resolve(queue.splice(index, 1)[0] as Received);
      return new Promise((resolve) => waiting.push({ match, resolve }));
    },
  };
}

function frame(message: object): string {
  const body = JSON.stringify({ jsonrpc: '2.0', ...message });
  return `Content-Length: ${String(Buffer.byteLength(body))}\r\n\r\n${body}`;
}

const TEMPLATE = '<h1>{{ titel }}</h1>\n<p>{{ title }}</p>\n';

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'lipi-language-server-'));
  mkdirSync(join(dir, 'src'));
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        lib: ['ES2022', 'DOM'],
        strict: true,
        skipLibCheck: true,
        types: [],
        customConditions: ['@lipi-js/source'],
        paths: { '@lipi-js/core': [join(PACKAGE, '../core/src/index.ts')] },
      },
      include: ['src'],
    }),
  );
  writeFileSync(
    join(dir, 'src/app.component.ts'),
    `import { Component } from '@lipi-js/core';

@Component({ selector: 'app-root', templateUrl: './app.component.html' })
export class AppComponent {
  title = 'Hello';
}
`,
  );
  html = join(dir, 'src/app.component.html');
  writeFileSync(html, TEMPLATE);
  uri = pathToFileURL(html).href;
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('LineMap', () => {
  it('converts offsets and positions', () => {
    const lines = new LineMap('ab\ncd\n');
    expect(lines.position(4)).toEqual({ line: 1, character: 1 });
    expect(lines.offset({ line: 1, character: 1 })).toBe(4);
    expect(lines.offset({ line: 0, character: 99 })).toBe(2);
    expect(lines.offset({ line: 9, character: 0 })).toBe(6);
  });
});

describe('startServer', () => {
  it('speaks LSP: diagnostics, hover, definition, completion and shutdown', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let exitCode: number | null = null;
    startServer(input, output, { onExit: (code) => (exitCode = code) });
    const messages = reader(output);

    input.write(frame({ id: 1, method: 'initialize', params: { capabilities: {} } }));
    const init = await messages.next((m) => m.id === 1);
    expect(init.result).toMatchObject({
      capabilities: { hoverProvider: true, definitionProvider: true, textDocumentSync: 1 },
      serverInfo: { name: 'lipi-language-server' },
    });

    input.write(frame({ method: 'initialized', params: {} }));
    input.write(
      frame({
        method: 'textDocument/didOpen',
        params: { textDocument: { uri, languageId: 'html', version: 1, text: TEMPLATE } },
      }),
    );
    const published = await messages.next((m) => m.method === 'textDocument/publishDiagnostics');
    expect(published.params).toEqual({
      uri,
      diagnostics: [
        {
          range: { start: { line: 0, character: 7 }, end: { line: 0, character: 12 } },
          severity: 1,
          code: 'LIPI-2030',
          source: 'lipi',
          message:
            "Property 'titel' does not exist on type 'AppComponent'. Did you mean 'title'? (TS2551)",
        },
      ],
    });

    // Fixing the typo in the editor clears the error.
    input.write(
      frame({
        method: 'textDocument/didChange',
        params: {
          textDocument: { uri, version: 2 },
          contentChanges: [{ text: TEMPLATE.replace('titel', 'title') }],
        },
      }),
    );
    const cleared = await messages.next((m) => m.method === 'textDocument/publishDiagnostics');
    expect(cleared.params).toEqual({ uri, diagnostics: [] });

    const position = { line: 1, character: 8 };
    input.write(
      frame({ id: 2, method: 'textDocument/hover', params: { textDocument: { uri }, position } }),
    );
    expect((await messages.next((m) => m.id === 2)).result).toEqual({
      contents: { kind: 'markdown', value: '```ts\n(property) AppComponent.title: string\n```' },
      range: { start: { line: 1, character: 6 }, end: { line: 1, character: 11 } },
    });

    input.write(
      frame({
        id: 3,
        method: 'textDocument/definition',
        params: { textDocument: { uri }, position },
      }),
    );
    expect((await messages.next((m) => m.id === 3)).result).toEqual([
      {
        uri: pathToFileURL(join(dir, 'src/app.component.ts')).href,
        range: { start: { line: 4, character: 2 }, end: { line: 4, character: 7 } },
      },
    ]);

    input.write(
      frame({
        id: 4,
        method: 'textDocument/completion',
        params: { textDocument: { uri }, position },
      }),
    );
    expect((await messages.next((m) => m.id === 4)).result).toContainEqual({
      label: 'title',
      kind: 10,
    });

    input.write(frame({ id: 5, method: 'workspace/symbol', params: { query: '' } }));
    expect((await messages.next((m) => m.id === 5)).error?.code).toBe(-32601);

    input.write(frame({ id: 6, method: 'shutdown' }));
    await messages.next((m) => m.id === 6);
    input.write(frame({ method: 'exit' }));
    await new Promise((r) => setTimeout(r, 10));
    expect(exitCode).toBe(0);
  });

  it('runs as the lipi-language-server command on stdio', async () => {
    const child = spawn(process.execPath, [join(PACKAGE, 'dist/bin.js')], {
      env: { ...process.env, NODE_OPTIONS: '' },
    });
    const messages = reader(child.stdout);
    child.stdin.write(frame({ id: 1, method: 'initialize', params: { capabilities: {} } }));
    const init = await messages.next((m) => m.id === 1);
    expect(init.result).toMatchObject({ serverInfo: { name: 'lipi-language-server' } });
    child.stdin.write(frame({ id: 2, method: 'shutdown' }));
    await messages.next((m) => m.id === 2);
    child.stdin.write(frame({ method: 'exit' }));
    const code = await new Promise<number | null>((r) => child.on('close', r));
    expect(code).toBe(0);
  }, 30_000);
});

/**
 * VS Code extension: starts the project's `lipi-language-server` (from its
 * installed @lipi-js/language-service, so it matches the project's compiler)
 * for HTML templates and TypeScript files.
 */
import { commands, window, workspace, type ExtensionContext } from 'vscode';
import {
  LanguageClient,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
} from 'vscode-languageclient/node';
import { serverModule } from './server-path';

let client: LanguageClient | undefined;

async function start(): Promise<void> {
  const [manifest] = await workspace.findFiles(
    '**/node_modules/@lipi-js/language-service/package.json',
    null,
    1,
  );
  if (manifest === undefined) {
    void window.showWarningMessage(
      'LIPI: @lipi-js/language-service is not installed in this workspace (npm install --save-dev @lipi-js/language-service).',
    );
    return;
  }
  const module = serverModule(manifest.fsPath);
  const server: ServerOptions = {
    run: { module, transport: TransportKind.stdio },
    debug: { module, transport: TransportKind.stdio },
  };
  const options: LanguageClientOptions = {
    documentSelector: [
      { scheme: 'file', language: 'html' },
      { scheme: 'file', language: 'typescript' },
    ],
  };
  client = new LanguageClient('lipi', 'LIPI', server, options);
  await client.start();
}

export async function activate(context: ExtensionContext): Promise<void> {
  context.subscriptions.push(
    commands.registerCommand('lipi.restartServer', async () => {
      await client?.stop();
      client = undefined;
      await start();
    }),
  );
  await start();
}

export async function deactivate(): Promise<void> {
  await client?.stop();
  client = undefined;
}

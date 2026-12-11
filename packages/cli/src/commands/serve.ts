import { findProjectRoot, untilStopped, type Command } from '../context.js';
import { importVite } from '../vite.js';

export const serveCommand: Command = {
  name: 'serve',
  aliases: ['dev'],
  summary: 'Start the development server (Vite with the project config)',
  usage: 'lipi serve [options]',
  options: {
    port: { type: 'number', alias: 'p', description: 'Port (default: 5173, or the next free one)' },
    host: { type: 'string', description: "Address to listen on (use '0.0.0.0' for the network)" },
    open: { type: 'boolean', alias: 'o', description: 'Open the browser' },
  },
  async run({ options }, ctx) {
    const root = findProjectRoot(ctx.cwd);
    const vite = await importVite(root);
    const server: Record<string, unknown> = {};
    if (options['port'] !== undefined) server['port'] = options['port'];
    if (options['host'] !== undefined) server['host'] = options['host'];
    if (options['open'] === true) server['open'] = true;
    const dev = await vite.createServer({ root, server });
    await dev.listen();
    for (const url of dev.resolvedUrls?.local ?? []) ctx.io.out(`  Local:   ${url}\n`);
    for (const url of dev.resolvedUrls?.network ?? []) ctx.io.out(`  Network: ${url}\n`);
    await untilStopped(ctx.signal);
    await dev.close();
    return 0;
  },
};

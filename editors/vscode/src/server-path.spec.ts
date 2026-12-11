import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { serverModule } from './server-path.js';

const dir = mkdtempSync(join(tmpdir(), 'lipi-vscode-'));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('serverModule', () => {
  it("finds the workspace's lipi-language-server", () => {
    const manifest = resolve(__dirname, '../../../packages/language-service/package.json');
    expect(serverModule(manifest)).toBe(
      resolve(__dirname, '../../../packages/language-service/dist/bin.js'),
    );
  });

  it('rejects other packages', () => {
    const other = join(dir, 'package.json');
    writeFileSync(
      other,
      JSON.stringify({ name: 'other', bin: { 'lipi-language-server': 'x.js' } }),
    );
    expect(() => serverModule(other)).toThrow(/is not an @lipi-js\/language-service package/);
  });

  it('rejects a server outside the package', () => {
    const manifest = join(dir, 'outside.json');
    for (const bin of ['../evil.js', '/tmp/evil.js', '.']) {
      writeFileSync(
        manifest,
        JSON.stringify({ name: '@lipi-js/language-service', bin: { 'lipi-language-server': bin } }),
      );
      expect(() => serverModule(manifest), bin).toThrow(/must be inside the package/);
    }
  });
});

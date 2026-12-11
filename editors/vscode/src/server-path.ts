import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';

/**
 * The server script of an installed `@lipi-js/language-service`, given the path
 * of its package.json (the `lipi-language-server` bin).
 */
export function serverModule(manifestPath: string): string {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    name?: string;
    bin?: Record<string, string>;
  };
  const bin = manifest.bin?.['lipi-language-server'];
  if (manifest.name !== '@lipi-js/language-service' || bin === undefined) {
    throw new Error(`${manifestPath} is not an @lipi-js/language-service package with a server.`);
  }
  const root = dirname(manifestPath);
  const module = resolve(root, bin);
  const inside = relative(root, module);
  if (
    inside === '' ||
    inside === '..' ||
    inside.startsWith(`..${sep}`) ||
    resolve(inside) === inside
  ) {
    throw new Error(`${manifestPath}: the server must be inside the package.`);
  }
  return module;
}

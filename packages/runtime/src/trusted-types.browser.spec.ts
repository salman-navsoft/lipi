/**
 * Trusted Types in a real browser: with the CSP below, string assignments to
 * HTML and script-URL sinks throw. LIPI's own template parsing and its
 * sanitized and bypassed values must still work (policies `lipi` and
 * `lipi#unsafe-bypass`).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { DomSanitizer } from '@lipi-js/core';
import { createOwner, runWithOwner } from '@lipi-js/reactivity/internal';
import {
  bindAttribute,
  bindProperty,
  sanitizeHtmlBinding,
  sanitizeResourceUrl,
  template,
} from './index.js';

beforeAll(() => {
  const meta = document.createElement('meta');
  meta.httpEquiv = 'Content-Security-Policy';
  meta.content =
    "require-trusted-types-for 'script'; trusted-types lipi lipi#unsafe-bypass 'allow-duplicates'";
  document.head.appendChild(meta);
});

const inScope = <T>(fn: () => T): T => runWithOwner(createOwner(null), fn);

describe('Trusted Types enforcement', () => {
  it('is active: a plain string to innerHTML throws', () => {
    const div = document.createElement('div');
    expect(() => {
      div.innerHTML = '<b>x</b>';
    }).toThrow(TypeError);
  });

  it("parses LIPI's compiled templates through the lipi policy", () => {
    const node = template('<p class="t">hello <b>world</b></p>')() as HTMLElement;
    expect(node.outerHTML).toBe('<p class="t">hello <b>world</b></p>');
  });

  it('assigns sanitized and explicitly trusted HTML', () => {
    const div = document.createElement('div');
    const trusted = new DomSanitizer().bypassSecurityTrustHtml(
      '<button onclick="void 0">t</button>',
    );
    inScope(() => {
      bindProperty(div, 'innerHTML', () =>
        sanitizeHtmlBinding('<b>ok</b><img src=x onerror="alert(1)">'),
      );
    });
    expect(div.innerHTML).toBe('<b>ok</b><img src="x">');
    const other = document.createElement('div');
    inScope(() => {
      bindProperty(other, 'innerHTML', () => sanitizeHtmlBinding(trusted));
    });
    expect(other.innerHTML).toBe('<button onclick="void 0">t</button>');
  });

  it('sets script URLs only from trusted resource URLs', () => {
    const script = document.createElement('script');
    script.type = 'text/plain'; // never executed
    const url = new DomSanitizer().bypassSecurityTrustResourceUrl('/trusted.js');
    inScope(() => {
      bindAttribute(script, 'src', () => sanitizeResourceUrl(url));
    });
    expect(script.getAttribute('src')).toBe('/trusted.js');
    expect(() => sanitizeResourceUrl('/untrusted.js')).toThrow(/LIPI-R301/);
    expect(() => {
      script.setAttribute('src', '/plain-string.js');
    }).toThrow(TypeError);
  });
});

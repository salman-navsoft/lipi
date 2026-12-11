// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { renderApplication } from '@lipi-js/platform-server';
import { createComponent, type ComponentRef } from '@lipi-js/runtime';
import { EmbedComponent, SecurityComponent } from './fixtures/security.js';

const refs: ComponentRef<object>[] = [];
afterEach(() => {
  for (const r of refs.splice(0)) r.destroy();
});
const mount = <T extends object>(type: new () => T): ComponentRef<T> => {
  const ref = createComponent(type);
  document.body.appendChild(ref.hostElement);
  refs.push(ref);
  return ref;
};
const $ = (root: Element, sel: string): Element => {
  const el = root.querySelector(sel);
  if (el === null) throw new Error(`no ${sel}`);
  return el;
};

describe('security contexts in compiled templates', () => {
  it('sanitizes [innerHTML] and [srcdoc], and keeps explicitly trusted HTML', () => {
    const ref = mount(SecurityComponent);
    const host = ref.hostElement;
    expect($(host, '#html').innerHTML).toBe('<b>bold</b><img src="x">');
    expect($(host, '#frame').getAttribute('srcdoc')).toBe('<b>bold</b><img src="x">');
    expect($(host, '#trusted').innerHTML).toBe('<button onclick="void 0">kept</button>');
    ref.instance.html.set('<i>next</i><a href="javascript:x">l</a>');
    expect($(host, '#html').innerHTML).toBe('<i>next</i><a href="unsafe:javascript:x">l</a>');
  });

  it('neutralizes URLs and srcset candidates', () => {
    const host = mount(SecurityComponent).hostElement;
    expect($(host, '#link').getAttribute('href')).toBe('unsafe:javascript:alert(1)');
    expect($(host, '#img').getAttribute('src')).toBe('unsafe:javascript:alert(1)');
    expect($(host, '#img').getAttribute('srcset')).toBe('ok.png 1x, unsafe:javascript:x 2x');
  });

  it('only accepts explicitly trusted resource URLs', () => {
    const ref = mount(EmbedComponent);
    expect(() => {
      ref.instance.src.set('https://evil.test/embed');
    }).toThrow(/LIPI-R301: Unsafe value in a resource URL context/);
    ref.instance.src.set(
      ref.instance.sanitizer.bypassSecurityTrustResourceUrl('https://player.test/embed/1'),
    );
    expect($(ref.hostElement, '#embed').getAttribute('src')).toBe('https://player.test/embed/1');
    expect(() => {
      ref.instance.src.set(ref.instance.sanitizer.bypassSecurityTrustHtml('x') as never);
    }).toThrow(/LIPI-R302/);
  });

  it('sanitizes the same way during server rendering', async () => {
    const { html } = await renderApplication(SecurityComponent, {
      url: '/',
      document: '<html><body><x-security></x-security></body></html>',
    });
    expect(html).toMatch(/<div id="html"[^>]*><b>bold<\/b><img src="x"><\/div>/);
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('<script');
    expect(html).toMatch(/href="unsafe:javascript:alert\(1\)"/);
  });
});

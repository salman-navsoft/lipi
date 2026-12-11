import { describe, expect, it } from 'vitest';
import {
  decodeEntities,
  parseDocument,
  parseFragment,
  serializeNode,
  ServerDocument,
  ServerElement,
  type ServerNode,
} from './dom.js';

const doc = new ServerDocument();
/** Narrows to an element (fails the test otherwise). */
function element(node: ServerNode | undefined): ServerElement {
  if (!(node instanceof ServerElement)) throw new Error('expected an element');
  return node;
}
const html = (nodes: readonly ServerNode[]) => nodes.map((n) => serializeNode(n, {})).join('');

describe('parsing and serializing', () => {
  it('round-trips compiler-style markup: void elements, comments, <!>, entities', () => {
    const source =
      '<div class="a" data-x="1 &amp; 2"><input disabled value="x"><br><!----><!>text &lt;b&gt; &#65;&#x42;</div>';
    expect(html(parseFragment(source, doc))).toBe(
      '<div class="a" data-x="1 &amp; 2"><input disabled="" value="x"><br><!----><!---->text &lt;b&gt; AB</div>',
    );
  });

  it('keeps script and style text raw, and decodes textarea and title text', () => {
    const nodes = parseFragment(
      '<style>a > b { x: "</" }</style><textarea>1 &lt; 2</textarea><script>if (a < b) {}</script>',
      doc,
    );
    expect((nodes[1] as ServerElement).value).toBe('1 < 2');
    expect(html(nodes)).toBe(
      '<style>a > b { x: "</" }</style><textarea>1 &lt; 2</textarea><script>if (a < b) {}</script>',
    );
  });

  it('parses <template> content separately, and whole documents', () => {
    const tpl = element(parseFragment('<template><p>x</p><!></template><b>after</b>', doc)[0]);
    expect(tpl.childNodes).toHaveLength(0);
    expect(tpl.content.childNodes.map((n) => n.nodeName)).toEqual(['P', '#comment']);
    const page = parseDocument(
      '<!doctype html><html lang="en"><head><title>T</title></head><body><app-root></app-root></body></html>',
    );
    expect(page.querySelector('app-root')).not.toBeNull();
    expect(serializeNode(page, {})).toBe(
      '<!DOCTYPE html><html lang="en"><head><title>T</title></head><body><app-root></app-root></body></html>',
    );
    expect(serializeNode(parseDocument('<p>bare</p>'), {})).toBe(
      '<html><head></head><body><p>bare</p></body></html>',
    );
  });

  it('escapes text, attributes and comments so content cannot become markup', () => {
    const el = doc.createElement('p');
    el.setAttribute('title', '"><script>x</script>');
    el.appendChild(doc.createTextNode('<script>alert(1)</script> & co'));
    el.appendChild(doc.createComment('--> <script>'));
    expect(serializeNode(el, {})).toBe(
      '<p title="&quot;&gt;&lt;script&gt;x&lt;/script&gt;">&lt;script&gt;alert(1)&lt;/script&gt; &amp; co<!-- &lt;script>--></p>',
    );
    expect(decodeEntities('&amp;lt; &unknown; &nbsp;')).toBe('&lt; &unknown;  ');
  });

  it('keeps content inside elements that browsers parse as raw text', () => {
    // Browsers parse <noscript> content as raw text: nothing in it may contain `</noscript`.
    const noscript = doc.createElement('noscript');
    const a = noscript.appendChild(doc.createElement('a'));
    a.setAttribute('title', '</noscript><img src=x onerror=alert(1)>');
    noscript.appendChild(doc.createComment('</noscript><img src=x onerror=alert(1)>'));
    expect(serializeNode(noscript, {})).not.toMatch(/<\/noscript>.*<\/noscript>|<img/);
    // Bound CSS can't end its <style> element.
    const style = doc.createElement('style');
    style.appendChild(
      doc.createTextNode('p { content: "</STYLE><img src=x onerror=alert(2)>" } a > b {}'),
    );
    expect(serializeNode(style, {})).toBe(
      '<style>p { content: "<\\/STYLE><img src=x onerror=alert(2)>" } a > b {}</style>',
    );
    // In SVG, <style> content is markup, so it is escaped like text.
    const svg = doc.createElement('svg');
    svg
      .appendChild(doc.createElement('style'))
      .appendChild(doc.createTextNode('<img src=x onerror=alert(3)> a > b'));
    expect(serializeNode(svg, {})).toBe(
      '<svg><style>&lt;img src=x onerror=alert(3)&gt; a &gt; b</style></svg>',
    );
    const inForeignObject = svg.appendChild(doc.createElement('foreignobject'));
    inForeignObject
      .appendChild(doc.createElement('style'))
      .appendChild(doc.createTextNode('a > b'));
    expect(serializeNode(inForeignObject, {})).toBe(
      '<foreignobject><style>a > b</style></foreignobject>',
    );
  });

  it('marks empty and adjacent text nodes when asked, and emits markers before nodes', () => {
    const p = doc.createElement('p');
    const a = p.appendChild(doc.createTextNode('a'));
    p.appendChild(doc.createTextNode('b'));
    p.appendChild(doc.createTextNode(''));
    expect(
      serializeNode(p, { preserveText: true, before: (n) => (n === a ? ['lipi:v1'] : []) }),
    ).toBe('<p><!--lipi:v1-->a<!--lipi:s-->b<!--lipi:t--></p>');
    expect(serializeNode(p, {})).toBe('<p>ab</p>');
  });
});

describe('elements', () => {
  it('reflects form state, classes and styles into attributes', () => {
    const form = element(
      parseFragment(
        '<form><input type="checkbox"><textarea></textarea><select><option value="a">A</option><option value="b">B</option></select></form>',
        doc,
      )[0],
    );
    const [box, area, select] = [0, 1, 2].map((i) => element(form.children[i])) as [
      ServerElement,
      ServerElement,
      ServerElement,
    ];
    box.checked = true;
    element(area).value = 'hi <you>';
    element(select).value = 'b';
    (box as unknown as { disabled: boolean }).disabled = true;
    box.classList.add('x', 'y');
    box.classList.toggle('x');
    box.style.setProperty('color', 'red');
    (box.style as unknown as Record<string, string>)['backgroundColor'] = 'blue';
    expect(serializeNode(form, {})).toBe(
      '<form><input type="checkbox" checked="" disabled="" class="y" style="color: red; background-color: blue;"><textarea>hi &lt;you&gt;</textarea><select><option value="a">A</option><option value="b" selected="">B</option></select></form>',
    );
    expect(element(select).selectedIndex).toBe(1);
    expect(box.style.getPropertyValue('color')).toBe('red');
  });

  it('serializes open shadow roots as declarative shadow DOM', () => {
    const host = doc.createElement('x-card');
    host.attachShadow({ mode: 'open' }).appendChild(doc.createElement('slot'));
    host.appendChild(doc.createTextNode('light'));
    expect(serializeNode(host, {})).toBe(
      '<x-card><template shadowrootmode="open"><slot></slot></template>light</x-card>',
    );
    expect(() => host.attachShadow({ mode: 'open' })).toThrow(/LIPI-S003/);
  });

  it('supports the tree operations the runtime uses', () => {
    const parent = doc.createElement('div');
    const a = parent.appendChild(doc.createTextNode('a'));
    const frag = doc.createDocumentFragment();
    frag.append('b', doc.createElement('i'));
    parent.insertBefore(frag, a);
    expect(frag.childNodes).toHaveLength(0);
    a.before('0');
    a.after(doc.createElement('u'), 'z');
    expect(parent.innerHTML).toBe('b<i></i>0a<u></u>z');
    expect(a.previousSibling?.textContent).toBe('0');
    const copy = element(parent.cloneNode(true));
    expect(copy.innerHTML).toBe(parent.innerHTML);
    parent.textContent = 'reset';
    expect(parent.innerHTML).toBe('reset');
    expect(() => parent.insertBefore(doc.createElement('b'), a)).toThrow(/LIPI-S001/);
    expect(() => parent.appendChild(parent)).toThrow(/LIPI-S001/);
    expect(parent.matches('div')).toBe(true);
    expect(() => doc.querySelector('div > p')).toThrow(/LIPI-S005/);
  });
});

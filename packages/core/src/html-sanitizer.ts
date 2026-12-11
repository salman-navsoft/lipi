/**
 * An allowlist HTML sanitizer for `[innerHTML]` and `[srcdoc]` bindings.
 * Works with any DOM that implements `<template>` parsing (browsers, and the
 * server DOM of @lipi-js/platform-server).
 */
import { trustedHtml } from './security.js';

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

const set = (...lists: string[]): ReadonlySet<string> =>
  new Set(lists.flatMap((l) => l.split(',')));

const VOID_ELEMENTS = set('area,br,col,hr,img,wbr');
/** Elements kept (with allowed attributes). Others are removed, keeping their (sanitized) content. */
const VALID_ELEMENTS = set(
  'area,br,col,hr,img,wbr',
  'colgroup,dd,dt,li,p,tbody,td,tfoot,th,thead,tr',
  'address,article,aside,blockquote,caption,center,del,details,dialog,dir,div,dl,figure,figcaption,footer,h1,h2,h3,h4,h5,h6,header,hgroup,ins,main,map,menu,nav,ol,pre,section,summary,table,ul',
  'a,abbr,acronym,audio,b,bdi,bdo,big,cite,code,data,dfn,em,font,i,kbd,label,mark,picture,q,ruby,rp,rt,s,samp,small,source,span,strike,strong,sub,sup,time,track,tt,u,var,video',
);
/** Removed together with everything inside. */
const DROP_WITH_CONTENT = set(
  'script,style,template,noscript,noembed,noframes,xmp,plaintext,title,textarea,select,option,iframe,object,embed,svg,math',
);
const URL_ATTRIBUTES = set('background,cite,href,itemtype,longdesc,poster,src,xlink:href');
const VALID_ATTRIBUTES = set(
  'abbr,accesskey,align,alt,autoplay,axis,bgcolor,border,cellpadding,cellspacing,class,clear,color,cols,colspan,compact,controls,coords,datetime,default,dir,download,face,headers,height,hidden,hreflang,hspace,ismap,itemscope,itemprop,kind,label,lang,language,loop,media,muted,nohref,nowrap,open,preload,rel,rev,role,rows,rowspan,rules,scope,scrolling,shape,size,sizes,span,srclang,srcset,start,summary,tabindex,target,title,translate,type,usemap,valign,value,vspace,width',
);

/** URLs that can run code (`javascript:`, `vbscript:`, non-image `data:`) are rejected. */
const SAFE_URL = /^(?!javascript:|vbscript:|data:(?!image\/(?:png|gif|jpe?g|webp|avif);))/i;

/** `url` if it can't run code; otherwise `unsafe:url`. */
export function sanitizeUrlValue(url: string): string {
  // eslint-disable-next-line no-control-regex -- browsers strip these before parsing the scheme
  const normalized = url.replace(/[\u0000- ]/g, '');
  return SAFE_URL.test(normalized) ? url : `unsafe:${url}`;
}

/** Each URL of a `srcset` value checked like sanitizeUrlValue. */
export function sanitizeSrcset(value: string): string {
  return value
    .split(',')
    .map((candidate) => {
      const [url = '', ...descriptor] = candidate.trim().split(/\s+/);
      return [sanitizeUrlValue(url), ...descriptor].join(' ');
    })
    .join(', ');
}

function encode(text: string, attribute: boolean): string {
  let out = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (attribute) out = out.replace(/"/g, '&quot;');
  return out;
}

interface Result {
  html: string;
  changed: boolean;
}

function sanitizeChildren(parent: Node, result: Result): void {
  for (let node = parent.firstChild; node !== null; node = node.nextSibling) {
    if (node.nodeType === TEXT_NODE) {
      result.html += encode(node.nodeValue ?? '', false);
      continue;
    }
    if (node.nodeType !== ELEMENT_NODE) {
      result.changed = true; // comments, processing instructions
      continue;
    }
    const el = node as Element;
    const name = el.localName.toLowerCase();
    if (DROP_WITH_CONTENT.has(name)) {
      result.changed = true;
      continue;
    }
    if (!VALID_ELEMENTS.has(name)) {
      result.changed = true;
      sanitizeChildren(el, result);
      continue;
    }
    let attrs = '';
    for (const attr of Array.from(el.attributes)) {
      const attrName = attr.name.toLowerCase();
      if (
        !VALID_ATTRIBUTES.has(attrName) &&
        !URL_ATTRIBUTES.has(attrName) &&
        !attrName.startsWith('aria-')
      ) {
        result.changed = true;
        continue;
      }
      let value = attr.value;
      if (URL_ATTRIBUTES.has(attrName)) value = sanitizeUrlValue(value);
      if (attrName === 'srcset') value = sanitizeSrcset(value);
      if (value !== attr.value) result.changed = true;
      attrs += ` ${attrName}="${encode(value, true)}"`;
    }
    result.html += `<${name}${attrs}>`;
    if (VOID_ELEMENTS.has(name)) continue;
    sanitizeChildren(el, result);
    result.html += `</${name}>`;
  }
}

/** Parses `html` without running anything (template content is inert). */
function parseInert(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = trustedHtml(html);
  return template.content;
}

/**
 * Removes everything not on the allowlist: scripts, event handler
 * attributes, `style`, `id` and `name` (DOM clobbering), forms, frames,
 * SVG and MathML; neutralizes unsafe URLs. The output is parsed again until
 * it no longer changes, which defeats mutation XSS (markup the browser
 * re-arranges into something dangerous). Throws LIPI-R303 if it never
 * settles.
 */
export function sanitizeHtml(html: string): string {
  let input = html;
  for (let round = 0; round < 5; round++) {
    const result: Result = { html: '', changed: false };
    sanitizeChildren(parseInert(input), result);
    if (result.html === input) return result.html;
    input = result.html;
  }
  throw new Error(
    'LIPI-R303: The HTML did not settle while being sanitized (a mutation XSS attempt?).',
  );
}

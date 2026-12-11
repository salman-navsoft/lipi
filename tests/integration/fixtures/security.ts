import { Component, DomSanitizer, inject, signal, type SafeResourceUrl } from '@lipi-js/core';

@Component({
  selector: 'x-security',
  template: `
    <div id="html" [innerHTML]="html()"></div>
    <div id="trusted" [innerHTML]="trusted"></div>
    <img id="img" [src]="url()" [srcset]="srcset()" />
    <a id="link" [href]="url()">link</a>
    <iframe id="frame" [srcdoc]="html()"></iframe>
  `,
})
export class SecurityComponent {
  readonly html = signal('<b>bold</b><script>alert(1)</script><img src=x onerror="alert(1)">');
  readonly url = signal('javascript:alert(1)');
  readonly srcset = signal('ok.png 1x, javascript:x 2x');
  readonly trusted = inject(DomSanitizer).bypassSecurityTrustHtml(
    '<button onclick="void 0">kept</button>',
  );
}

@Component({
  selector: 'x-embed',
  template: `<iframe id="embed" [src]="src()"></iframe>`,
})
export class EmbedComponent {
  readonly sanitizer = inject(DomSanitizer);
  readonly src = signal<string | SafeResourceUrl | null>(null);
}

# Security

## Reporting a vulnerability

**Please don't report security problems in public issues.**

LIPI has not been released, and a private reporting channel (an email address
or GitHub private vulnerability reporting) does not exist yet. Setting one up
is a v1.0 release blocker (see [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md)).
Until then, contact the maintainers privately before disclosing anything.

The channel, the response times the maintainers commit to, and how fixes
and advisories are published will be stated here when it is set up.

## Supported versions

| Version          | Supported            |
| ---------------- | -------------------- |
| unreleased (0.x) | No: development only |

Once 1.0 is released, the latest minor version of the current major receives
security fixes.

## What LIPI protects against

LIPI's defaults are designed so that application data rendered in templates
can't run code. Details: [docs/template-grammar.md §9.6](docs/template-grammar.md#96-security)
and ADR-031 in [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md).

- **No HTML from text.** `{{ }}` and property bindings set text or properties;
  they never parse HTML.
- **Sanitized HTML.** `[innerHTML]` and `[srcdoc]` go through an allowlist
  sanitizer (`sanitizeHtml`) that removes scripts, event handlers, `style`,
  forms, frames, SVG and MathML, and re-parses until the result is stable
  (mutation XSS).
- **Checked URLs.** `javascript:`, `vbscript:` and non-image `data:` URLs in
  URL bindings get an `unsafe:` prefix. Resource URLs (`<iframe [src]>`,
  `<script [src]>`, …) only accept values explicitly trusted with
  `DomSanitizer.bypassSecurityTrustResourceUrl()`.
- **Compile-time rejection** of `<script>` in templates, `on*` property or
  attribute bindings, `[outerHTML]`, and `[attr.srcdoc]`/`[attr.innerHTML]`.
- **Trusted Types.** Compiled templates and sanitized HTML use the policy
  `lipi`; values from `bypassSecurityTrust…` use `lipi#unsafe-bypass`. A
  Content Security Policy can allow the first and forbid the second:

  ```text
  Content-Security-Policy: require-trusted-types-for 'script'; trusted-types lipi
  ```

  The `lipi` policy accepts whatever HTML the framework's instruction set is
  given: it vouches for compiled templates because their markup is fixed at
  build time, not because it inspects them. `template()` from
  `@lipi-js/runtime` (the instruction compiled templates call) and anything in a
  package's `/internal` entry point are therefore trusted sinks. Application
  code must not call them with strings built from user input; with
  `trusted-types lipi`, such calls are not blocked.

- **XSRF.** `@lipi-js/http` sends the `XSRF-TOKEN` cookie as an `X-XSRF-TOKEN`
  header on mutating requests to the page's own origin only. The server must
  set the cookie and check the header.
- **Server rendering.** `createRequestHandler()` takes the public origin from
  its configuration, never from the `Host` header (which would allow SSRF);
  never serves files outside the client build or dotfiles; sends
  `X-Content-Type-Options: nosniff`. Only request targets that are a path
  are accepted (`GET http://other.host/` gets 400), and the page shell is
  never served unrendered. Transferred state is escaped so it can't break
  out of its `<script>` element. The server serializer escapes `<` and `>`
  in attribute values and comments (browsers parse `<noscript>` content as
  raw text) and breaks up `</style>` and `</script>` inside those elements,
  so bound text and component CSS can't end them.
- **Dependencies.** Framework packages have no third-party runtime
  dependencies; `pnpm audit` is part of the release checklist.

## What you are responsible for

- **Templates are code.** Template expressions run with the component's
  privileges and can reach JavaScript globals (`constructor.constructor`
  included), as in Angular. Never build a template from user input; user
  data belongs in bindings.
- **`bypassSecurityTrust…`** disables the checks for that value. Only pass
  values you control, never user input.
- **Content Security Policy and other response headers** (HSTS, frame
  options) are set by your server. LIPI never evaluates strings as code, so
  it doesn't need `unsafe-eval`. Component styles are added as `<style>`
  elements at runtime, so `style-src` needs `'unsafe-inline'` when
  components have styles (nonces are not supported yet).
- **Server-side authorization.** Route guards control navigation in the
  browser; they don't protect data. Check permissions on the server.
- **Secrets.** Anything in client code or in transferred state is visible to
  users.

# LIPI template grammar

This is the reference for the template syntax accepted by `@lipi-js/compiler`
(sections 1–8) and for what compiled templates do (section 9). Parsing
produces an AST and diagnostics. What bindings _mean_ (which properties
exist, which component an element is, whether names resolve) is decided
afterwards by analysis.

Templates look like Angular templates. The parser is written independently.

## 1. Lexical structure

| Construct     | Syntax                         | Notes                                                                                                                             |
| ------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Element       | `<name attr…>` … `</name>`     | Names: a letter, then any of `A-Z a-z 0-9 : . _ -`. Case is preserved; closing tags match case-insensitively.                     |
| Void element  | `<br>`, `<img …>`, `<input …>` | `area base br col embed hr img input link meta source track wbr`. A closing tag such as `</br>` is an error.                      |
| Self-closing  | `<x />`                        | Allowed for void elements, custom elements (name contains `-`), namespaced names (`a:b`) and anything inside `<svg>` or `<math>`. |
| Text          | any other characters           | HTML character references are decoded (see §6).                                                                                   |
| Interpolation | `{{ expression }}`             | Allowed in text and in plain attribute values. `}}` inside a string literal does not end it.                                      |
| Comment       | `<!-- … -->`                   | Kept in the AST as `Comment`.                                                                                                     |
| Block         | `@name (parameters) { … }`     | See §3. `@` must be followed by a letter to start a block.                                                                        |
| Block close   | `}`                            | In text, `}` always closes a block.                                                                                               |
| Let           | `@let name = expression;`      | See §3.5.                                                                                                                         |

**Raw-text elements:** the content of `<style>` (and of `<script>`, which is
rejected) is taken literally. `<textarea>` and `<title>` contain escapable
raw text: entities and `{{ }}` work, but tags and blocks do not.

**No implied end tags:** unlike browsers, LIPI doesn't auto-close elements
such as `<p>` or `<li>`. Every non-void element needs an explicit closing tag
(or `/>`, where allowed).

## 2. Attributes

```ebnf
attribute     = textAttr | property | attrBinding | classBinding | styleBinding
              | event | twoWay | reference | structural ;
textAttr      = name [ "=" value ] ;                     (* value may contain {{ }} *)
property      = "[" name "]" "=" value ;
attrBinding   = "[attr." name "]" "=" value ;
classBinding  = "[class." name "]" "=" value  |  "[class]" "=" value ;
styleBinding  = "[style." name [ "." unit ] "]" "=" value  |  "[style]" "=" value ;
event         = "(" [ ( "window" | "document" ) ":" ] name { "." modifier } ")" "=" value ;
twoWay        = "[(" name ")]" "=" value ;
reference     = "#" identifier [ "=" identifier ] ;
structural    = "*" identifier [ "=" value ] ;
value         = '"' … '"' | "'" … "'" | unquoted ;
```

| Written                                | AST node                                | Fields                                                                                     |
| -------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------ |
| `id="main"`                            | `TextAttribute`                         | `name`, `value`                                                                            |
| `title="Hi {{ name }}"`                | `BoundAttribute` (`type: 'property'`)   | value is an `Interpolation`                                                                |
| `[value]="x"`                          | `BoundAttribute` (`property`)           |                                                                                            |
| `[attr.aria-label]="x"`                | `BoundAttribute` (`attribute`)          | `name: 'aria-label'`                                                                       |
| `[class.active]="x"` / `[class]="x"`   | `BoundAttribute` (`class` / `classMap`) |                                                                                            |
| `[style.width.px]="x"` / `[style]="x"` | `BoundAttribute` (`style` / `styleMap`) | `unit: 'px'`                                                                               |
| `(click)="f($event)"`                  | `BoundEvent`                            | `modifiers: ['enter']` for `(keydown.enter)`; `target` for `(window:resize)`               |
| `[(value)]="model"`                    | `TwoWayBinding`                         | target must be `a`, `a.b` or `a[b]` (no `?.`, no calls)                                    |
| `#ref`, `#f="ngForm"`                  | `Reference`                             | `value` is the export name                                                                 |
| `*ngIf="cond"`                         | `StructuralAttribute`                   | value kept as raw text; its microsyntax is parsed during analysis; at most one per element |

Duplicate attribute names on one element are an error. Bindings and events
require a non-empty value.

## 3. Blocks

### 3.1 `@if`

```ebnf
ifBlock = "@if" "(" expression [ ";" "as" identifier ] ")" "{" template "}"
          { "@else" "if" "(" expression [ ";" "as" identifier ] ")" "{" template "}" }
          [ "@else" "{" template "}" ] ;
```

`@else if` / `@else` must follow the previous branch directly. Whitespace and
comments in between are allowed and dropped. Nothing may follow a final
`@else`.

### 3.2 `@for`

```ebnf
forBlock   = "@for" "(" identifier "of" expression ";" forParam { ";" forParam } ")"
             "{" template "}" [ "@empty" "{" template "}" ] ;
forParam   = "track" expression
           | "let" alias { "," alias } ;
alias      = identifier "=" ( "$index" | "$first" | "$last" | "$even" | "$odd" | "$count" ) ;
```

Exactly one `track` is required. `track $index` is valid for static lists.
Alias names must be unique and differ from the item name.

### 3.3 `@switch`

```ebnf
switchBlock = "@switch" "(" expression ")" "{" { caseBlock | defaultBlock } "}" ;
caseBlock   = "@case" "(" expression ")" "{" template "}" ;
defaultBlock = "@default" "{" template "}" ;
```

Only `@case`/`@default` (plus whitespace and comments) may appear directly
inside `@switch`. At most one `@default` is allowed.

### 3.4 Nesting

Blocks and elements nest freely, but must be properly nested: a closing tag
can't close an element opened outside the current block, and a block can't
end while an element opened inside it is still open.

### 3.5 `@let`

```ebnf
letDecl = "@let" identifier "=" expression ";" ;
```

The value ends at the first `;` outside strings and brackets. Scoping rules
(for example, use before declaration) are checked by analysis.

## 4. Expressions

Expressions are a JavaScript subset, parsed by LIPI's own parser and
compiled to JavaScript ahead of time (ADR-008). The subset is not a sandbox:
an expression runs with the component's privileges and can reach
JavaScript globals through prototype properties. Templates are trusted code
written by the developer, as in Angular; user data belongs in bindings.

```ebnf
action      = assignment { ";" assignment } [ ";" ] ;        (* event handlers *)
binding     = pipe ;                                            (* everything else *)
pipe        = conditional { "|" identifier { ":" conditional } } ;
assignment  = conditional [ "=" assignment ] ;                  (* target: a.b or a[b] *)
conditional = logicalOr [ "?" conditional ":" conditional ] ;
logicalOr   = logicalAnd { ( "||" | "??" ) logicalAnd } ;
logicalAnd  = equality { "&&" equality } ;
equality    = relational { ( "==" | "!=" | "===" | "!==" ) relational } ;
relational  = additive { ( "<" | ">" | "<=" | ">=" ) additive } ;
additive    = multiplicative { ( "+" | "-" ) multiplicative } ;
multiplicative = exponent { ( "*" | "/" | "%" ) exponent } ;
exponent    = prefix [ "**" exponent ] ;                         (* right-associative *)
prefix      = ( "!" | "-" | "+" | "typeof" ) prefix | postfix ;
postfix     = primary { "." name | "?." name | "?.[" expr "]" | "?.(" args ")"
                      | "[" expr "]" | "(" args ")" | "!" } ;
args        = [ arg { "," arg } [ "," ] ] ;
arg         = arrow | nested ;
arrow       = ( identifier | "(" [ identifier { "," identifier } ] ")" ) "=>" bodyExpr ;
primary     = number | string | "true" | "false" | "null" | "undefined" | "this"
            | identifier | "(" nested ")" | "[" [ nested { "," nested } [ "," ] ] "]"
            | "{" [ entry { "," entry } [ "," ] ] "}" ;
entry       = ( identifier | string | number ) ":" nested | identifier ;
nested      = binding (in bindings) | assignment (in actions) ;
```

- **Pipes** are allowed in bindings only (also inside parentheses,
  arguments and literals). Pipe arguments are conditionals.
- **Assignments and `;` statements** are allowed in event handlers only.
- **Arrow functions** may only appear directly as call arguments, with an
  expression body: `items().filter(x => x.done)`.
- **Numbers**: decimal, fractional, exponent and hex (`0xff`).
  **Strings**: single or double quoted, with escapes `\n \r \t \b \f \v \0
\xHH \uHHHH \u{H…}`.
- `$event` (in event handlers) and template variables are ordinary
  identifiers. Analysis resolves them.

**Not supported** (each has a dedicated error, LIPI-1302): `new`,
`function`, `class`, `delete`, `void`, `in`, `instanceof`, other statement
keywords, template literals, private names, `++`/`--`, compound and logical
assignment (`+=`, `??=`, …), spread, the comma operator, bitwise operators,
array holes, and block-bodied arrows.

## 5. Source locations

Every AST node has a `span` with `[start, end)` UTF-16 offsets into the
template. Expressions inside attribute values and interpolations are mapped
back through entity decoding, so `[x]="a &amp;&amp; b"` reports exact
positions. `SourceFile.location(offset)` converts an offset to a 1-based line
and column. `formatDiagnostic` prints a code frame.

## 6. Escaping

| Literal | Write                                                         |
| ------- | ------------------------------------------------------------- |
| `@`     | `&#64;` or `&commat;`                                         |
| `{`     | `&#123;` or `&lbrace;`                                        |
| `}`     | `&#125;` or `&rbrace;`                                        |
| `<`     | `&lt;`                                                        |
| `&`     | `&amp;` (a lone `&` followed by a space is also kept as text) |

Numeric references (`&#…;`, `&#x…;`) work for every valid code point. Named
references are limited to a built-in set: markup escapes, typography,
common symbols, currency and arrows. See `NAMED_ENTITIES` in
`@lipi-js/compiler-parser`. Unknown names are reported as LIPI-1003. Use the
numeric form instead.

## 7. Diagnostics

All parse problems are reported as diagnostics. The parser never throws, and
it continues after errors to report as many as possible.

| Code      | Meaning                                                                                   |
| --------- | ----------------------------------------------------------------------------------------- |
| LIPI-1001 | Unterminated start tag                                                                    |
| LIPI-1002 | Invalid attribute syntax (stray `=`, missing or unterminated value)                       |
| LIPI-1003 | Unknown named entity                                                                      |
| LIPI-1004 | Unterminated interpolation (`{{` without `}}`)                                            |
| LIPI-1005 | Unterminated comment                                                                      |
| LIPI-1006 | Incomplete block (no `{`, or unterminated parameters). Also a literal `@` before a letter |
| LIPI-1007 | Malformed `@let`                                                                          |
| LIPI-1008 | Malformed closing tag                                                                     |
| LIPI-1009 | Numeric reference that is not a valid character                                           |
| LIPI-1101 | Closing tag without a matching open element                                               |
| LIPI-1102 | Unclosed element                                                                          |
| LIPI-1103 | Closing tag on a void element                                                             |
| LIPI-1104 | Self-closing a normal HTML element                                                        |
| LIPI-1105 | Duplicate attribute                                                                       |
| LIPI-1106 | Invalid binding (name, missing value, two-way target, several `*` directives)             |
| LIPI-1107 | `<script>` in a template (removed from the AST)                                           |
| LIPI-1108 | Closing tag crosses a block boundary                                                      |
| LIPI-1201 | Unknown block                                                                             |
| LIPI-1202 | `}` with no open block                                                                    |
| LIPI-1203 | Unclosed block                                                                            |
| LIPI-1204 | Misplaced `@else`/`@empty`/`@case`/`@default`                                             |
| LIPI-1205 | Invalid block parameters                                                                  |
| LIPI-1206 | Invalid content directly inside `@switch`                                                 |
| LIPI-1301 | Unexpected token in an expression                                                         |
| LIPI-1302 | Unsupported JavaScript syntax                                                             |
| LIPI-1303 | Assignment in a binding                                                                   |
| LIPI-1304 | Pipe in an event handler                                                                  |
| LIPI-1305 | Invalid assignment target                                                                 |
| LIPI-1306 | Arrow function outside a call argument                                                    |
| LIPI-1307 | Empty expression                                                                          |
| LIPI-1308 | Unterminated string literal                                                               |
| LIPI-1309 | Invalid character or number                                                               |

Each expression reports at most one error (the first). The rest of that
expression is replaced by an `Empty` node.

## 8. Known parser limitations

- No implied end tags and no HTML foster-parenting: templates must be
  well-formed.
- Named entities are a subset of HTML's (§6).
- The parser preserves whitespace exactly. The compiler then collapses it
  (§9.5).
- `*` structural attributes are desugared by the parser (§9.11).
- Identifiers are ASCII only.

## 9. Semantics of compiled templates

### 9.1 Names

An identifier in an expression resolves, innermost first, to:

- an arrow-function parameter;
- `$event` (event handlers only);
- `@for` variables: the item, `$index`, `$first`, `$last`, `$even`,
  `$odd`, `$count`, and `let` aliases;
- an `@if (…; as x)` alias;
- an `@let` (only after its declaration);
- a `#ref`, visible throughout its view, including before its element;
- otherwise, a **member of the component instance**.

`this.x` is the same as `x`. Member names aren't checked against the class
yet; template type-checking is planned.

### 9.2 Elements and components

An element is a component if a component's selector matches it. The
template's scope is the component itself plus its `imports`. Static
attributes and binding names take part in matching, so `li[app-todo-item]`
matches `<li app-todo-item>`.

`imports` may also name **declaration groups**: exported `const` arrays of
components, directives, pipes or other groups, such as `FormsModule` and
`ReactiveFormsModule` from `@lipi-js/forms`
(`export const FormsModule = [NgForm, NgModel, …] as const`). A
declaration reached through several groups is in scope once.

On a component element:

- `[x]` must be an input;
- `name="text"` sets an input when one is named `name`;
- `[(x)]` needs `x` and `xChange`, i.e. a `model()`;
- `(e)` subscribes to an output `e`, otherwise it's a DOM event on the host;
- `[class.x]`, `[style.x]` and `[attr.x]` apply to the host element.

Custom elements (names with `-`) that match no component are an error.

### 9.3 Bindings

| Syntax                      | Runtime effect                                                                                                                                                       |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{{ e }}`                   | Text node content; `null`/`undefined` render as `''`.                                                                                                                |
| `[prop]="e"`                | DOM property. `class`, `for`, `readonly`, `tabindex`, … map to `className`, `htmlFor`, `readOnly`, `tabIndex`, …; names containing `-` or `:` are set as attributes. |
| `name="a {{ b }}"`          | Same as a property binding to the interpolated string.                                                                                                               |
| `[attr.x]="e"`              | Attribute; `null`/`undefined` remove it.                                                                                                                             |
| `[class.x]`, `[class]`      | Toggle one class / manage a set (string, array or object). Static classes stay.                                                                                      |
| `[style.x.unit]`, `[style]` | One style (empty values remove it) / an object or string of styles.                                                                                                  |
| `(event)="…"`               | `addEventListener`; `(window:x)`/`(document:x)` listen globally; `(keydown.enter)`, `(keydown.control.k)` filter keys (system keys must match exactly).              |
| `[(x)]="target"`            | Component two-way binding: a writable signal target is `.set()`, any other target is assigned.                                                                       |
| `#ref`                      | The element (or, on a component, the component instance).                                                                                                            |

Constant expressions are folded at compile time, e.g. `{{ 1 + 2 }}` becomes
static text and `[attr.role]="'button'"` a static attribute.

### 9.4 Change detection (ADR-006)

- Signal reads update exactly the bindings that read them.
- Bindings that read component members re-evaluate after every template
  event handler of that component, after its inputs change, and when
  `markForCheck(component)` is called. So plain fields such as
  `count = count + 1` in a `(click)` update the view.
- A plain field changed elsewhere (a timer, a fetch callback) needs
  `markForCheck(this)`, or better, a signal.

### 9.5 Whitespace

- Whitespace-only text that contains a line break (indentation) is removed.
- Other whitespace-only text becomes one space.
- In other text, runs of whitespace collapse to one space.
- `<pre>`, `<textarea>` and `<style>` content is kept exactly.
- Comments are removed.

### 9.6 Security

Bindings to DOM sinks are checked by security context (ADR-031). The
compiler picks the context from the element and the property.

| Binding                                                                                                                                          | Context      | At runtime                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ | -------------------------------------------------------------------------------------------------------- |
| `[innerHTML]`, `[srcdoc]`                                                                                                                        | HTML         | Sanitized with an allowlist (`sanitizeHtml`), or a `SafeHtml` used as is                                 |
| `[href]`, `[src]`, `action`, `formaction`, `poster`, `cite`, …                                                                                   | URL          | `javascript:`, `vbscript:` and non-image `data:` URLs get an `unsafe:` prefix; a `SafeUrl` is used as is |
| `[srcset]`                                                                                                                                       | URL list     | Each candidate URL is checked                                                                            |
| `<iframe [src]>`, `<frame [src]>`, `<embed [src]>`, `<object [data]>`, `<object [codebase]>`, `<script [src]>`, `<base [href]>`, `<link [href]>` | resource URL | Only a `SafeResourceUrl` is accepted; anything else throws LIPI-R301                                     |

- Binding `on*` properties or attributes is an error (LIPI-2008).
- `[outerHTML]` is an error (it would replace the element). So are the
  attribute forms `[attr.srcdoc]` / `[attr.innerHTML]`: use the property
  bindings, which are sanitized (LIPI-2009).
- `<script>` elements can't appear in templates (LIPI-1107).
- A trusted value for one context can't be used in another (LIPI-R302).
- Under Trusted Types (`require-trusted-types-for 'script'`), allow the
  policies `lipi` (compiled templates and sanitized HTML) and
  `lipi#unsafe-bypass` (values from `bypassSecurityTrust…`). Leave out the
  second to forbid bypasses.
- Text bindings never parse HTML.

### 9.7 Styles

`styles`, `styleUrl` and `styleUrls` (`.css` only) are compiled per component:

- **Emulated** (default): selectors are rewritten with a per-component
  attribute, and `:host` / `:host(sel)` target the host element.
- **None**: CSS is global.
- **ShadowDom**: the component renders into an open shadow root with its own
  `<style>`.

CSS is injected once per component type.

### 9.8 HTML the browser would rearrange

Templates are cloned from parsed HTML, so structures the HTML parser silently
changes are compile errors:

- `<tr>` directly in `<table>` (LIPI-3001);
- other elements where the table parser doesn't allow them: anything but
  `<tr>` in `<thead>`/`<tbody>`/`<tfoot>`, anything but `<td>`/`<th>` in
  `<tr>`, anything but table sections, `<caption>` and `<colgroup>` in
  `<table>` (LIPI-3001). Use an attribute selector for components there
  (`<tr app-row>`);
- text directly in table-structure elements (LIPI-3001);
- block elements inside `<p>` (LIPI-3002);
- nested `<a>`, `<form>` or `<button>` (LIPI-3002).

Not checked: content model rules the parser applies elsewhere (for
example inside `<select>`, which browsers handle differently).

### 9.9 Compiler diagnostics

| Code      | Meaning                                                                                                                |
| --------- | ---------------------------------------------------------------------------------------------------------------------- |
| LIPI-2001 | Unknown element (a `-` name that no imported component, or directive selecting it by name, matches)                    |
| LIPI-2002 | Several components match one element                                                                                   |
| LIPI-2003 | Property binding is not an input of the component/directives (or of any directive on an `<ng-template>`)               |
| LIPI-2004 | `[(x)]` without input `x` and output `xChange`                                                                         |
| LIPI-2005 | Required input not bound                                                                                               |
| LIPI-2006 | Content inside a component element that has no matching `<ng-content>`                                                 |
| LIPI-2007 | `[(x)]` on an element where no directive provides input `x` and output `xChange` (for `ngModel`: import `FormsModule`) |
| LIPI-2008 | Binding to an `on*` property/attribute                                                                                 |
| LIPI-2009 | `[outerHTML]`, or the attribute forms `[attr.srcdoc]` / `[attr.innerHTML]`                                             |
| LIPI-2010 | Unknown pipe (not in `imports`)                                                                                        |
| LIPI-2012 | `#ref="name"` with no directive exporting `name` on the element                                                        |
| LIPI-2013 | Assignment to a template variable                                                                                      |
| LIPI-2014 | Duplicate `@let` / `#ref` name in one scope                                                                            |
| LIPI-2015 | Invalid selector                                                                                                       |
| LIPI-2017 | `<ng-container>` with attributes or bindings                                                                           |
| LIPI-2018 | `<ng-content>` with attributes other than `select`, or fallback content                                                |
| LIPI-2020 | Metadata or `imports` the compiler can't read statically, or a package without LIPI metadata                           |
| LIPI-2021 | Template/style file missing, or a non-`.css` style file                                                                |
| LIPI-2030 | Type error in a template expression or binding (`lipi check`, `lipi build`; see section 10)                            |
| LIPI-3001 | Table structure the browser would rearrange                                                                            |
| LIPI-3002 | Element nesting the browser would rearrange (`<p>`, nested `<a>`, `<form>` or `<button>`)                              |
| LIPI-3003 | Event modifiers on a non-keyboard event                                                                                |

### 9.10 Directives

`@Directive({ selector, exportAs?, providers? })` classes listed in `imports`
attach to every element their selector matches (any number per element,
alongside at most one component). Bindings go to the directive inputs and
outputs with matching names (`input()`/`output()`/`model()`, including
aliases), and otherwise to the DOM. A static attribute with an input's name
sets that input. Directives get an element injector, which provides
`ElementRef` (and, on `<ng-template>`, `TemplateRef` and `ViewContainerRef`)
and their `providers`. Element injectors chain through ancestor elements
(also into `@if`/`@for`/`@switch` bodies), so `NgSwitchCase` can inject the
enclosing `NgSwitch`.

Directives on the same element can inject each other in any order: each is
created on first injection, and a cycle fails with `LIPI-DI002`. For a
directive, the element counts as "self": `inject(X, { skipSelf: true })`
skips the whole element, as in Angular. If the element also has a
component, the directives' `ngAfterViewInit` runs after the component is
created; from then on the component is injectable on the element by its
class. A component's own `providers` that refer to the class itself need
`forwardRef(() => TheClass)`, as in Angular.

### 9.11 `<ng-template>`, `*` syntax and `<ng-container>`

- `<ng-template>` renders nothing by itself: it is a `TemplateRef`, which
  directives (or `#ref` + `NgTemplateOutlet`) render.
- `let-x="key"` reads `key` from the view context; `let-x` reads `$implicit`.
  Contexts are reactive: assigning `view.context.key` updates the bindings
  that read it.
- `*dir="…"` wraps the element in an `<ng-template>`:
  - the first expression binds `[dir]`;
  - `key expr` (or `key: expr`) binds `[dirKey]`;
  - `let a = key` and `expr as a` declare context variables;
  - parts are separated by `;` or `,`;
  - if `[dir]` is not bound, a plain `dir` attribute is added.

  For example, `*ngFor="let x of xs; trackBy: f"` becomes
  `<ng-template ngFor let-x [ngForOf]="xs" [ngForTrackBy]="f">`.

- A plain `<ng-container>` (no attributes) renders only its children. With
  `*dir` it becomes the content of the generated `<ng-template>`.

### 9.12 Pipes

`{{ value | name:arg1:arg2 }}` uses a `@Pipe({ name, pure? })` class from
`imports`, instantiated once per usage site (and view). It is created with
the component's injector, and its `ngOnDestroy` runs with the view.

- **Pure** pipes (the default) run untracked and are memoized: the same
  input and arguments (compared with `Object.is`) return the previous result.
- **Impure** pipes run on every evaluation of their binding.

Pipes are not allowed in event handlers.

### 9.13 Content projection

A component template marks slots with `<ng-content select="…" />` (and one
optional default `<ng-content />`). When a parent writes content inside the
component's element, the compiler assigns each top-level node to the first
slot whose selector matches it (elements, by static attributes and binding
names), and otherwise to the default slot. Content belongs to the parent: it
is created once with the parent's scope and injector and stays bound to the
parent's data. If the slot is inside a block that hides it, the nodes are
kept (with their state) and come back when it is shown again.

Packages expose their components, directives and pipes to the compiler with
`"lipi": { "metadata": "./lipi-metadata.json" }` in `package.json`.
`extractPackageMetadata()` from `@lipi-js/compiler` generates that file from
the sources. `@lipi-js/common` ships one.

### 9.14 Current limitations

- **No template type-checking:** member names and argument types are not
  checked against the component class.
- **Inputs declared in a base class** are not seen by the compiler: declare
  inputs and outputs on the component class itself.
- **Packages** can provide components, directives and pipes only through a
  `lipi-metadata.json` (§9.13).
- Directive `host` metadata is not supported: use `inject(ElementRef)` with
  an effect.
- Directives can't inject the component on their element from their
  constructor (it is created after them); use `ngAfterViewInit`.
- `ngAfterViewInit` of directives runs right after the directives of the
  element are created (after the element's component, when there is one).
- `ViewContainerRef` is available only on `<ng-template>`.

## 10. Type-checking

`lipi check` (and `lipi build`, before building) type-checks the project's
TypeScript and every component template with the project's `tsconfig.json`
and its strictness settings. Template errors are reported as `LIPI-2030`
at the template expression, with the TypeScript message and code:

```text
src/app/app.component.html:3:16 - error LIPI-2030: Property 'titel' does not exist on type 'AppComponent'. Did you mean 'title'? (TS2551)
```

How: for each component the compiler writes a _type-check block_, a static
method inside the component class (in a copy of the file that only
TypeScript sees) that restates the template in TypeScript (ADR-035).
Templates can therefore use private and protected members, as at runtime.

| Template                                   | Checked as                                                                                                                                                    |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Expressions, `{{ }}`, event handlers       | Against the component class (`this`), with the project's strictness (`'user' is possibly 'null'`, …)                                                          |
| `@if (c)` / `@else if` / `@if (c; as x)`   | `if` statements: `c` narrows inside the branch; an alias `x` has the narrowed type, also in event handlers                                                    |
| `@for (x of xs; track …)`                  | `xs` must be iterable (or `null`/`undefined`); `x` has the element type; `$index`/`$count` are numbers, `$first`/`$last`/`$even`/`$odd` booleans              |
| `@switch` / `@case`                        | A `switch`: case values must be comparable with the switched value                                                                                            |
| `@let x = e`                               | A `const` with the type of `e`                                                                                                                                |
| `x \| pipe: a`                             | The pipe's `transform(x, a)`                                                                                                                                  |
| `[input]="e"`, `input="text"`, `[(x)]="t"` | `e` (or the string, or `t` / the value of signal `t`) must be assignable to the input's type; for `[(x)]`, the `xChange` value must be assignable back to `t` |
| `(output)="…"` on a component or directive | `$event` has the output's type (`output<T>()` → `T`, `model<T>()` change → `T`)                                                                               |
| `(click)="…"`, `(window:resize)="…"`       | `$event` is the DOM event type (`MouseEvent`, …; `Event` for unknown names)                                                                                   |
| `#ref`                                     | The element type (`HTMLInputElement`, …), the component instance, the directive (`#r="exportAs"`), or `TemplateRef` on `<ng-template>`                        |

Not checked, or checked loosely:

- DOM property, attribute, class and style bindings (`[value]`, `[attr.x]`,
  `[class.x]`, `[style.x]`): the expression is checked, but not against the
  DOM property's type.
- Generic components and directives are checked with their type parameters
  as `unknown` (no inference from inputs). `NgFor` declares `trackBy` so
  that typed functions are accepted.
- `<ng-template let-x>` variables (and so `*ngFor` / `*ngIf` locals) are
  `any`: their context type isn't known statically.
- Narrowing of `@if (c)` without an alias doesn't reach event handlers
  (as in TypeScript closures); signal calls such as `@if (user())` don't
  narrow `user()` (use `@if (user(); as u)`).
- The dev server (`lipi serve`) does not type-check; run `lipi check`.

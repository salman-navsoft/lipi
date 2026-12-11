# @lipi-js/i18n

Translations with a reactive locale and ICU message syntax.

Dependencies: `@lipi-js/core`.

```ts
bootstrapApplication(App, {
  providers: [
    provideI18n({
      locale: 'en',
      fallbackLocale: 'en',
      catalogs: {
        en: {
          home: { title: 'Welcome, {name}' },
          cart: { items: '{n, plural, =0 {Empty} one {# item} other {# items}}' },
        },
        hi: () => import('./i18n/hi.json'), // loaded on first use
      },
    }),
  ],
});
```

```html
<!-- imports: [TranslatePipe] -->
<h1>{{ 'home.title' | translate: { name: user().name } }}</h1>
<p>{{ 'cart.items' | translate: { n: items().length } }}</p>
<button (click)="i18n.setLocale('hi')">हिन्दी</button>
```

## API

| API                                                            | Does                                                                                                     |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `provideI18n({ locale, catalogs, fallbackLocale?, missing? })` | Catalogs are objects (nested keys become dotted: `home.title`) or loaders.                               |
| `I18n.t(key, params?)`                                         | The formatted message. Reactive: templates and `computed()` update when the locale changes.              |
| `I18n.locale()`, `.locales`, `.ready()`                        | The current locale (signal), the known locales, and whether its catalog is loaded.                       |
| `await I18n.setLocale(locale)`                                 | Loads the catalog if needed, then switches. Loading counts as a pending task, so server rendering waits. |
| `I18n.has(key)`, `await I18n.whenReady()`                      | Checks and waiting.                                                                                      |
| `translate` pipe (`TranslatePipe`)                             | `{{ 'key' \| translate: params }}`. Impure, so it follows the locale.                                    |
| `parseMessage`, `formatMessage`                                | The message format on its own.                                                                           |

A missing key falls back to `fallbackLocale`, then to `missing(key,
locale)`, which defaults to the key itself. While a lazy catalog is loading,
keys show as themselves.

## Message syntax (ICU subset)

| Syntax                                                               | Example                                                             |
| -------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Parameter                                                            | `Hello, {name}`                                                     |
| Plural (`Intl.PluralRules`; `=N` first; `#` = the number, localized) | `{n, plural, =0 {none} one {# file} few {# files} other {# files}}` |
| Ordinal                                                              | `{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}`     |
| Select                                                               | `{gender, select, female {She} male {He} other {They}}`             |
| Number                                                               | `{n, number}`, `{n, number, percent}`, `{n, number, integer}`       |
| Date                                                                 | `{d, date, short}` (also `medium`, `long`, `full`)                  |
| Quoting                                                              | `''` is an apostrophe; `'{literal}'`                                |

`other` is required in plural, selectordinal and select. Invalid messages
fail when first used, with `LIPI-I001` and the position.

## Extracting keys

```bash
lipi i18n extract                      # src/** → src/i18n/en.json
lipi i18n extract --out src/i18n/hi.json --dry-run
```

It finds literal keys in `'key' | translate` and `t('key')` in `.html` and
`.ts` files (not specs). New keys are added to the catalog with the key as
a placeholder value. Keys no longer found are reported but kept. Keys
built at runtime (`t(prefix + id)`) can't be found.

## Error codes

| Code        | Meaning                                                                   |
| ----------- | ------------------------------------------------------------------------- |
| `LIPI-I001` | A message is not valid ICU syntax (the error gives the key and position). |
| `LIPI-I002` | No catalog for the requested locale (lists the known locales).            |

## Not included

- An `i18n` attribute or compile-time translation of templates. Messages
  are looked up at runtime.
- Locale-aware `LOCALE_ID` switching for `@lipi-js/common`'s pipes. They use
  the `LOCALE_ID` provided at startup; for live switching, format inside
  messages with `{n, number}` / `{d, date}`.
- Right-to-left layout handling; set `dir` yourself.

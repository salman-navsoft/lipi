/** Public metadata types accepted by `@Component`. */

import type { Provider, Type } from '@lipi-js/di';

/** A class constructor (the same type as in @lipi-js/di). */
export type { Type } from '@lipi-js/di';

/** How component styles are scoped (ARCHITECTURE §3.6). */
export const ViewEncapsulation = {
  /** Styles are scoped to the component by attribute rewriting. The default. */
  Emulated: 'emulated',
  /** Styles are global. */
  None: 'none',
  /** The component renders into a shadow root; styles live inside it. */
  ShadowDom: 'shadow-dom',
} as const;
export type ViewEncapsulation = (typeof ViewEncapsulation)[keyof typeof ViewEncapsulation];

/** Entries of `imports`: component classes, possibly in nested arrays. */
export type ComponentImport = Type | readonly ComponentImport[];

interface BaseComponentMetadata {
  /**
   * CSS selector that places this component in templates, e.g. `'app-card'`
   * or `'button[app-button]'`. Optional for components that are only created
   * programmatically or by the router.
   */
  selector?: string;
  /**
   * Standalone components (and, from STEP 8, directives and pipes) used in
   * this component's template. Use the function form when the referenced
   * classes are defined later (circular module imports).
   */
  imports?: readonly ComponentImport[] | (() => readonly ComponentImport[]);
  /** Defaults to `ViewEncapsulation.Emulated`. */
  encapsulation?: ViewEncapsulation;
  /**
   * Services provided by this component's injector: the component and its
   * descendants get these instances instead of the app-wide ones.
   */
  providers?: readonly Provider[];
}

type TemplateMetadata =
  | {
      /** Inline template. */
      template: string;
      templateUrl?: never;
    }
  | {
      /** Template file, resolved by the compiler relative to the component's source file. */
      templateUrl: string;
      template?: never;
    };

type StyleMetadata =
  | {
      /** Inline styles. */
      styles?: string | readonly string[];
      /** Style file, resolved by the compiler relative to the component's source file. */
      styleUrl?: string;
      styleUrls?: never;
    }
  | {
      styles?: string | readonly string[];
      /** Several style files, resolved like `styleUrl`. */
      styleUrls?: readonly string[];
      styleUrl?: never;
    };

/** Options for `@Component`. Exactly one of `template` / `templateUrl` is required. */
export type ComponentMetadata = BaseComponentMetadata & TemplateMetadata & StyleMetadata;

import { describe, expect, it } from 'vitest';
import { Component, isComponent, ViewEncapsulation, type ComponentMetadata } from './index.js';
import {
  COMPONENT_DEF,
  DEFINITION_VERSION,
  getComponentDef,
  requireComponentDef,
} from './internal.js';

describe('@Component', () => {
  it('attaches a normalized definition to the class', () => {
    @Component({
      selector: 'app-home',
      templateUrl: './home.component.html',
      styleUrl: './home.component.css',
    })
    class HomeComponent {
      title = 'Hello LIPI';
    }

    const def = getComponentDef(HomeComponent);
    expect(def).toMatchObject({
      version: DEFINITION_VERSION,
      type: HomeComponent,
      name: 'HomeComponent',
      selector: 'app-home',
      hostTagName: 'app-home',
      template: { kind: 'url', url: './home.component.html' },
      styles: [{ kind: 'url', url: './home.component.css' }],
      encapsulation: ViewEncapsulation.Emulated,
    });
    expect(def?.selectors).toHaveLength(1);
    expect(Object.isFrozen(def)).toBe(true);
    expect(isComponent(HomeComponent)).toBe(true);
    // The class still works as a normal class.
    expect(new HomeComponent().title).toBe('Hello LIPI');
  });

  it('stores inline template and styles', () => {
    @Component({ template: '<p>{{ x }}</p>', styles: ['p { color: red }', 'b {}'] })
    class Inline {}
    const def = requireComponentDef(Inline);
    expect(def.template).toEqual({ kind: 'inline', source: '<p>{{ x }}</p>' });
    expect(def.styles).toEqual([
      { kind: 'inline', source: 'p { color: red }' },
      { kind: 'inline', source: 'b {}' },
    ]);
    expect(def.selector).toBeNull();
    expect(def.hostTagName).toBeNull();
  });

  it('accepts a single styles string, styleUrls and an encapsulation mode', () => {
    @Component({
      template: '',
      styles: 'a {}',
      styleUrls: ['./a.css', './b.css'],
      encapsulation: ViewEncapsulation.ShadowDom,
    })
    class Styled {}
    const def = requireComponentDef(Styled);
    expect(def.styles.map((s) => s.kind)).toEqual(['inline', 'url', 'url']);
    expect(def.encapsulation).toBe('shadow-dom');
  });

  it('uses no host tag name for attribute selectors', () => {
    @Component({ selector: '[app-row]', template: '' })
    class Row {}
    expect(requireComponentDef(Row).hostTagName).toBeNull();
  });

  it('does not treat undecorated subclasses as components', () => {
    @Component({ selector: 'app-base', template: '' })
    class Base {}
    class Derived extends Base {}
    expect(isComponent(Derived)).toBe(false);
    expect(COMPONENT_DEF in Derived).toBe(true); // inherited static…
    expect(getComponentDef(Derived)).toBeNull(); // …but ignored
  });

  it('allows a decorated subclass to have its own definition', () => {
    @Component({ selector: 'app-base2', template: 'base' })
    class Base {}
    @Component({ selector: 'app-derived2', template: 'derived' })
    class Derived extends Base {}
    expect(requireComponentDef(Derived).selector).toBe('app-derived2');
    expect(requireComponentDef(Base).selector).toBe('app-base2');
  });

  it('rejects being applied twice', () => {
    expect(() => {
      @Component({ template: 'a' })
      @Component({ template: 'b' })
      class Twice {}
      return Twice;
    }).toThrow(/LIPI-C004/);
  });

  it('rejects legacy (experimentalDecorators) invocation', () => {
    class Legacy {}
    const decorate = Component({ template: '' }) as unknown as (target: unknown) => void;
    expect(() => {
      decorate(Legacy);
    }).toThrow(/LIPI-C001.*experimentalDecorators/);
  });

  it('rejects use on something other than a class', () => {
    const decorate = Component({ template: '' }) as unknown as (
      target: unknown,
      context: unknown,
    ) => void;
    expect(() => {
      decorate(() => undefined, { kind: 'method', name: 'm' });
    }).toThrow(/LIPI-C001/);
  });

  describe('metadata validation', () => {
    const define = (meta: unknown) => () => {
      @Component(meta as ComponentMetadata)
      class C {}
      return C;
    };

    it.each<[string, unknown, string]>([
      ['no template', {}, "a 'template' or 'templateUrl' is required"],
      ['both templates', { template: '', templateUrl: 'x.html' }, 'not both'],
      ['non-string template', { template: 1 }, "'template' must be a string"],
      ['empty templateUrl', { templateUrl: ' ' }, "'templateUrl' must be a non-empty string"],
      ['bad styles', { template: '', styles: [1] }, "'styles' must be a string or an array"],
      ['both styleUrl(s)', { template: '', styleUrl: 'a', styleUrls: ['b'] }, 'not both'],
      ['empty styleUrl', { template: '', styleUrl: '' }, "'styleUrl' must be a non-empty string"],
      ['bad styleUrls', { template: '', styleUrls: 'a.css' }, "'styleUrls' must be an array"],
      ['typo in option', { template: '', templateURL: 'x' }, "unknown option 'templateURL'"],
      ['non-string selector', { template: '', selector: 1 }, "'selector' must be a string"],
      [
        'bad encapsulation',
        { template: '', encapsulation: 'shadow' },
        "'encapsulation' must be one of",
      ],
      ['class as imports', { template: '', imports: class X {} }, "'imports' must be an array"],
      ['metadata not object', null, 'metadata must be an object'],
    ])('rejects %s', (_label, meta, message) => {
      expect(define(meta)).toThrow(/LIPI-C003/);
      expect(define(meta)).toThrow(message);
    });

    it('rejects invalid selectors with the selector error', () => {
      expect(define({ template: '', selector: 'div span' })).toThrow(/LIPI-C002/);
    });

    it('names the component in the error', () => {
      expect(() => {
        @Component({} as ComponentMetadata)
        class ProfilePage {}
        return ProfilePage;
      }).toThrow("on 'ProfilePage'");
    });
  });

  it('rejects metadata combinations at the type level', () => {
    // These lines must fail type checking (`pnpm typecheck` verifies the directives).
    // @ts-expect-error -- a template is required
    const noTemplate: ComponentMetadata = { selector: 'x' };
    // @ts-expect-error -- template and templateUrl are exclusive
    const both: ComponentMetadata = { template: '', templateUrl: 'a.html' };
    // @ts-expect-error -- styleUrl and styleUrls are exclusive
    const styles: ComponentMetadata = { template: '', styleUrl: 'a', styleUrls: ['b'] };
    expect([noTemplate, both, styles]).toHaveLength(3);
  });
});

describe('isComponent / requireComponentDef', () => {
  it('rejects non-components with a helpful error', () => {
    class Plain {}
    expect(isComponent(Plain)).toBe(false);
    expect(isComponent(undefined)).toBe(false);
    expect(isComponent({})).toBe(false);
    expect(() => requireComponentDef(Plain)).toThrow(
      "LIPI-C005: 'Plain' is not a component. Add the @Component decorator.",
    );
  });
});

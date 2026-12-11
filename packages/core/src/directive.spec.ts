import { describe, expect, it } from 'vitest';
import { Directive, Pipe, type DirectiveMetadata } from './index.js';
import { getDirectiveDef, getPipeDef, requireDirectiveDef, requirePipeDef } from './internal.js';

describe('@Directive', () => {
  it('records a definition', () => {
    class Svc {}
    @Directive({ selector: '[appX]', exportAs: 'x', providers: [Svc] })
    class X {}
    const def = requireDirectiveDef(X);
    expect(def).toMatchObject({ name: 'X', selector: '[appX]', exportAs: 'x', providers: [Svc] });
    expect(def.selectors).toHaveLength(1);
  });

  it.each<[unknown, RegExp]>([
    [{}, /'selector' must be a string/],
    [{ selector: 'a b' }, /LIPI-C002/],
    [{ selector: '[x]', foo: 1 }, /unknown option 'foo'/],
    [{ selector: '[x]', providers: {} }, /'providers' must be an array/],
    [{ selector: '[x]', exportAs: 'a-b' }, /'exportAs' must be an identifier/],
  ])('rejects %j', (meta, error) => {
    expect(() => {
      @Directive(meta as DirectiveMetadata)
      class D {}
      return D;
    }).toThrow(error);
  });

  it('is not inherited by undecorated subclasses', () => {
    @Directive({ selector: '[b]' })
    class Base {}
    class Sub extends Base {}
    expect(getDirectiveDef(Sub)).toBeNull();
    expect(() => requireDirectiveDef(Sub)).toThrow(/LIPI-C005: 'Sub' is not a directive/);
  });
});

describe('@Pipe', () => {
  it('records a definition (pure by default)', () => {
    @Pipe({ name: 'twice' })
    class Twice {
      transform(v: number) {
        return v * 2;
      }
    }
    @Pipe({ name: 'now', pure: false })
    class Now {
      transform() {
        return Date.now();
      }
    }
    expect(requirePipeDef(Twice)).toMatchObject({ name: 'twice', className: 'Twice', pure: true });
    expect(getPipeDef(Now)?.pure).toBe(false);
  });

  it('requires a valid name and a transform method', () => {
    expect(() => {
      @Pipe({ name: 'bad-name' })
      class P {
        transform() {
          return 1;
        }
      }
      return P;
    }).toThrow(/'name' must be an identifier/);
    expect(() => {
      @Pipe({ name: 'p' })
      class P {}
      return P;
    }).toThrow(/must implement transform/);
  });
});

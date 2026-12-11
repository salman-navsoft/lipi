import { describe, expect, it, vi } from 'vitest';
import {
  Component,
  createEnvironmentInjector,
  DestroyRef,
  inject,
  Injectable,
  InjectionToken,
  Injector,
  computed,
  effect,
  input,
  model,
  output,
  signal,
  type AfterViewInit,
  type OnChanges,
  type OnDestroy,
  type OnInit,
  type SimpleChanges,
} from './index.js';
import { createComponentInstance } from './internal.js';
import { createOwner, disposeOwner } from '@lipi-js/reactivity/internal';

describe('createComponentInstance', () => {
  it('creates an instance of the component class', () => {
    @Component({ selector: 'app-hello', template: '' })
    class Hello {
      title = 'Welcome to LIPI';
      count = signal(0);
      increment() {
        this.count.update((v) => v + 1);
      }
    }
    const ref = createComponentInstance(Hello);
    expect(ref.instance).toBeInstanceOf(Hello);
    ref.instance.increment();
    expect(ref.instance.count()).toBe(1);
    expect(ref.def.name).toBe('Hello');
    expect(ref.destroyed).toBe(false);
  });

  it('rejects classes that are not components', () => {
    class Plain {}
    expect(() => createComponentInstance(Plain)).toThrow(/LIPI-C005/);
  });

  it('runs lifecycle hooks in order', () => {
    const log: string[] = [];
    @Component({ template: '' })
    class Life implements OnChanges, OnInit, AfterViewInit, OnDestroy {
      name = input('');
      constructor() {
        log.push('constructor');
      }
      ngOnChanges(changes: SimpleChanges) {
        log.push(`changes:${Object.keys(changes).join(',')}`);
      }
      ngOnInit() {
        log.push(`init:${this.name()}`);
      }
      ngAfterViewInit() {
        log.push('afterViewInit');
      }
      ngOnDestroy() {
        log.push('destroy');
      }
    }
    const ref = createComponentInstance(Life, { inputs: { name: 'a' } });
    ref.afterViewInit();
    ref.setInput('name', 'b');
    ref.destroy();
    expect(log).toEqual([
      'constructor',
      'changes:name',
      'init:a',
      'afterViewInit',
      'changes:name',
      'destroy',
    ]);
  });

  it('skips ngOnChanges when no inputs were bound initially', () => {
    const changes = vi.fn();
    @Component({ template: '' })
    class NoBindings {
      value = input(1);
      ngOnChanges = changes;
    }
    createComponentInstance(NoBindings);
    expect(changes).not.toHaveBeenCalled();
  });

  it('runs hooks untracked, so an outer effect does not depend on them', () => {
    const s = signal(0);
    @Component({ template: '' })
    class ReadsSignal {
      ngOnInit() {
        s();
      }
    }
    const runs = vi.fn();
    effect(() => {
      runs();
      createComponentInstance(ReadsSignal, { parentOwner: null }).destroy();
    });
    s.set(1);
    expect(runs).toHaveBeenCalledTimes(1);
  });

  describe('ownership & cleanup', () => {
    it('owns effects created in field initializers, the constructor and hooks', () => {
      const s = signal(0);
      const seen: string[] = [];
      @Component({ template: '' })
      class Effects {
        fieldEffect = effect(() => seen.push(`field ${s()}`));
        constructor() {
          effect(() => seen.push(`ctor ${s()}`));
        }
        ngOnInit() {
          effect(() => seen.push(`init ${s()}`));
        }
      }
      const ref = createComponentInstance(Effects);
      s.set(1);
      ref.destroy();
      s.set(2);
      expect(seen).toEqual(['field 0', 'ctor 0', 'init 0', 'field 1', 'ctor 1', 'init 1']);
    });

    it('is destroyed with its parent owner', () => {
      const cleanup = vi.fn();
      @Component({ template: '' })
      class Child {
        e = effect((onCleanup) => {
          onCleanup(cleanup);
        });
      }
      const parent = createOwner(null);
      createComponentInstance(Child, { parentOwner: parent });
      disposeOwner(parent);
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    it('runs ngOnDestroy when the parent owner is disposed, after its own effects are disposed', () => {
      const log: string[] = [];
      @Component({ template: '' })
      class Child {
        e = effect((onCleanup) => {
          onCleanup(() => log.push('effect cleanup'));
        });
        ngOnDestroy() {
          log.push('ngOnDestroy');
        }
      }
      const parent = createOwner(null);
      const ref = createComponentInstance(Child, { parentOwner: parent });
      disposeOwner(parent);
      expect(log).toEqual(['effect cleanup', 'ngOnDestroy']);
      expect(ref.destroyed).toBe(true);
    });

    it('destroy() is idempotent and disposes even if ngOnDestroy throws', () => {
      const cleanup = vi.fn();
      @Component({ template: '' })
      class Throws {
        e = effect((onCleanup) => {
          onCleanup(cleanup);
        });
        ngOnDestroy() {
          throw new Error('destroy failed');
        }
      }
      const ref = createComponentInstance(Throws);
      expect(() => {
        ref.destroy();
      }).toThrow('destroy failed');
      expect(cleanup).toHaveBeenCalledTimes(1);
      expect(ref.destroyed).toBe(true);
      expect(() => {
        ref.destroy();
      }).not.toThrow();
    });

    it('rejects operations after destroy', () => {
      @Component({ template: '' })
      class C {
        x = input(0);
        done = output();
      }
      const ref = createComponentInstance(C);
      ref.destroy();
      expect(() => {
        ref.setInput('x', 1);
      }).toThrow(/LIPI-C016/);
      expect(() => ref.subscribe('done', () => undefined)).toThrow(/LIPI-C016/);
      expect(() => {
        ref.afterViewInit();
      }).toThrow(/LIPI-C016/);
    });

    it('runs ngAfterViewInit only once', () => {
      @Component({ template: '' })
      class C {
        ngAfterViewInit = vi.fn();
      }
      const ref = createComponentInstance(C);
      ref.afterViewInit();
      expect(() => {
        ref.afterViewInit();
      }).toThrow(/LIPI-C017/);
      expect(ref.instance.ngAfterViewInit).toHaveBeenCalledTimes(1);
    });
  });

  describe('failures during creation', () => {
    it('disposes everything when the constructor throws', () => {
      const s = signal(0);
      const runs = vi.fn(() => s());
      @Component({ template: '' })
      class Broken {
        e = effect(runs);
        constructor() {
          throw new Error('ctor failed');
        }
      }
      expect(() => createComponentInstance(Broken)).toThrow('ctor failed');
      s.set(1);
      expect(runs).toHaveBeenCalledTimes(1);
    });

    it('disposes everything when ngOnInit throws (without calling ngOnDestroy)', () => {
      const s = signal(0);
      const runs = vi.fn(() => s());
      const destroy = vi.fn();
      @Component({ template: '' })
      class Broken {
        e = effect(runs);
        ngOnInit() {
          throw new Error('init failed');
        }
        ngOnDestroy = destroy;
      }
      expect(() => createComponentInstance(Broken)).toThrow('init failed');
      s.set(1);
      expect(runs).toHaveBeenCalledTimes(1);
      expect(destroy).not.toHaveBeenCalled();
    });
  });
});

describe('inputs', () => {
  it('reads defaults and bound values as signals', () => {
    @Component({ template: '' })
    class Card {
      title = input('untitled');
      subtitle = input<string>();
    }
    const ref = createComponentInstance(Card);
    expect(ref.instance.title()).toBe('untitled');
    expect(ref.instance.subtitle()).toBeUndefined();
    ref.setInputs({ title: 'Hello', subtitle: 'World' });
    expect(ref.instance.title()).toBe('Hello');
    expect(ref.instance.subtitle()).toBe('World');
    expect(ref.inputNames).toEqual(['title', 'subtitle']);
  });

  it('are reactive', () => {
    @Component({ template: '' })
    class Doubler {
      value = input(1);
      doubled = computed(() => this.value() * 2);
    }
    const ref = createComponentInstance(Doubler);
    const seen: number[] = [];
    effect(() => seen.push(ref.instance.doubled()));
    ref.setInput('value', 5);
    expect(seen).toEqual([2, 10]);
  });

  it('applies several inputs in one batch with one ngOnChanges call', () => {
    const effectRuns = vi.fn();
    const changes: SimpleChanges[] = [];
    @Component({ template: '' })
    class Pair {
      a = input(0);
      b = input(0);
      e = effect(() => {
        effectRuns(this.a() + this.b());
      });
      ngOnChanges(c: SimpleChanges) {
        changes.push(c);
      }
    }
    const ref = createComponentInstance(Pair);
    effectRuns.mockClear();
    ref.setInputs({ a: 1, b: 2 });
    expect(effectRuns).toHaveBeenCalledTimes(1);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toEqual({
      a: { previousValue: undefined, currentValue: 1, firstChange: true },
      b: { previousValue: undefined, currentValue: 2, firstChange: true },
    });
  });

  it('reports previous values and omits unchanged inputs', () => {
    const changes: SimpleChanges[] = [];
    @Component({ template: '' })
    class C {
      a = input(0);
      b = input(0);
      ngOnChanges(c: SimpleChanges) {
        changes.push(c);
      }
    }
    const ref = createComponentInstance(C, { inputs: { a: 1, b: 1 } });
    ref.setInputs({ a: 2, b: 1 });
    ref.setInputs({ a: 2 });
    expect(changes).toEqual([
      {
        a: { previousValue: undefined, currentValue: 1, firstChange: true },
        b: { previousValue: undefined, currentValue: 1, firstChange: true },
      },
      { a: { previousValue: 1, currentValue: 2, firstChange: false } },
    ]);
  });

  it('supports aliases', () => {
    @Component({ template: '' })
    class Aliased {
      label = input('', { alias: 'text' });
    }
    const ref = createComponentInstance(Aliased, { inputs: { text: 'hi' } });
    expect(ref.instance.label()).toBe('hi');
    expect(() => {
      ref.setInput('label', 'x');
    }).toThrow("has no input named 'label'. Available inputs: text.");
  });

  it('applies transforms to bound values', () => {
    const booleanAttribute = (v: boolean | string) => v === '' || v === true || v === 'true';
    @Component({ template: '' })
    class Toggle {
      disabled = input(false, { transform: booleanAttribute });
      size = input.required({ transform: (v: string | number) => Number(v) });
    }
    const ref = createComponentInstance(Toggle, { inputs: { disabled: '', size: '12' } });
    expect(ref.instance.disabled()).toBe(true);
    expect(ref.instance.size()).toBe(12);
  });

  it('requires required inputs to be provided', () => {
    @Component({ template: '' })
    class NeedsUser {
      user = input.required<string>();
      id = input.required<number>({ alias: 'userId' });
    }
    expect(() => createComponentInstance(NeedsUser)).toThrow(
      "LIPI-C014: 'NeedsUser' requires inputs 'user', 'userId', but no value was provided.",
    );
    const ref = createComponentInstance(NeedsUser, { inputs: { user: 'ada', userId: 1 } });
    expect(ref.instance.user()).toBe('ada');
  });

  it('rejects reading a required input before it is set', () => {
    @Component({ template: '' })
    class Eager {
      user = input.required<string>();
      greeting = this.user(); // read in a field initializer
    }
    expect(() => createComponentInstance(Eager, { inputs: { user: 'x' } })).toThrow(
      "LIPI-C011: A required input of 'Eager' was read before a value was set.",
    );
  });

  it('rejects unknown input names without applying any input', () => {
    @Component({ template: '' })
    class C {
      a = input(0);
    }
    const ref = createComponentInstance(C);
    expect(() => {
      ref.setInputs({ a: 1, nope: 2 });
    }).toThrow(/LIPI-C013.*'nope'/);
    expect(ref.instance.a()).toBe(0);
  });

  it('are read-only signals for the component', () => {
    @Component({ template: '' })
    class C {
      a = input(0);
    }
    const ref = createComponentInstance(C);
    expect('set' in ref.instance.a).toBe(false);
  });
});

describe('outputs', () => {
  it('emits to subscribers by public name', () => {
    @Component({ template: '' })
    class Picker {
      picked = output<string>();
      renamed = output<number>({ alias: 'changed' });
    }
    const ref = createComponentInstance(Picker);
    const picked = vi.fn();
    const changed = vi.fn();
    ref.subscribe('picked', picked);
    ref.subscribe('changed', changed);
    ref.instance.picked.emit('a');
    ref.instance.renamed.emit(1);
    expect(picked).toHaveBeenCalledWith('a');
    expect(changed).toHaveBeenCalledWith(1);
    expect(ref.outputNames).toEqual(['picked', 'changed']);
  });

  it('supports unsubscribe', () => {
    @Component({ template: '' })
    class C {
      done = output();
    }
    const ref = createComponentInstance(C);
    const listener = vi.fn();
    const sub = ref.subscribe('done', listener);
    ref.instance.done.emit();
    sub.unsubscribe();
    ref.instance.done.emit();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('runs every listener even if one throws, then rethrows', () => {
    @Component({ template: '' })
    class C {
      done = output();
    }
    const ref = createComponentInstance(C);
    const second = vi.fn();
    ref.subscribe('done', () => {
      throw new Error('listener failed');
    });
    ref.subscribe('done', second);
    expect(() => {
      ref.instance.done.emit();
    }).toThrow('listener failed');
    expect(second).toHaveBeenCalled();
  });

  it('calls listeners untracked', () => {
    const s = signal(0);
    @Component({ template: '' })
    class C {
      done = output();
    }
    const ref = createComponentInstance(C);
    ref.subscribe('done', () => s());
    const runs = vi.fn();
    effect(() => {
      runs();
      ref.instance.done.emit();
    });
    s.set(1);
    expect(runs).toHaveBeenCalledTimes(1);
  });

  it('stops emitting and accepting listeners after destroy', () => {
    @Component({ template: '' })
    class C {
      done = output();
    }
    const ref = createComponentInstance(C);
    const listener = vi.fn();
    ref.subscribe('done', listener);
    const emitter = ref.instance.done;
    ref.destroy();
    emitter.emit();
    expect(listener).not.toHaveBeenCalled();
    expect(() => emitter.subscribe(() => undefined)).toThrow(/LIPI-C020/);
  });

  it('rejects unknown output names', () => {
    @Component({ template: '' })
    class C {}
    const ref = createComponentInstance(C);
    expect(() => ref.subscribe('x', () => undefined)).toThrow(
      "LIPI-C013: 'C' has no output named 'x'. It declares no outputs.",
    );
  });
});

describe('model', () => {
  it('is an input plus a <name>Change output', () => {
    @Component({ template: '' })
    class Checkbox {
      checked = model(false);
      toggle() {
        this.checked.update((v) => !v);
      }
    }
    const ref = createComponentInstance(Checkbox, { inputs: { checked: true } });
    expect(ref.inputNames).toEqual(['checked']);
    expect(ref.outputNames).toEqual(['checkedChange']);
    const changes = vi.fn();
    ref.subscribe('checkedChange', changes);

    ref.instance.toggle(); // component write → emits
    expect(ref.instance.checked()).toBe(false);
    expect(changes).toHaveBeenCalledWith(false);

    ref.setInput('checked', true); // parent write → no emit
    expect(ref.instance.checked()).toBe(true);
    expect(changes).toHaveBeenCalledTimes(1);
  });

  it('does not emit when the value does not change', () => {
    @Component({ template: '' })
    class C {
      value = model(1);
    }
    const ref = createComponentInstance(C);
    const changes = vi.fn();
    ref.instance.value.subscribe(changes);
    ref.instance.value.set(1);
    expect(changes).not.toHaveBeenCalled();
  });

  it('uses the alias for both input and output names', () => {
    @Component({ template: '' })
    class C {
      v = model.required<string>({ alias: 'value' });
    }
    expect(() => createComponentInstance(C)).toThrow(/requires input 'value'/);
    const ref = createComponentInstance(C, { inputs: { value: 'x' } });
    expect(ref.outputNames).toEqual(['valueChange']);
    expect(ref.instance.v.asReadonly()()).toBe('x');
  });
});

describe('input/output declaration rules', () => {
  it('rejects input(), output() and model() outside component creation', () => {
    expect(() => input()).toThrow(/LIPI-C010: input\(\)/);
    expect(() => input.required()).toThrow(/LIPI-C010: input\.required\(\)/);
    expect(() => output()).toThrow(/LIPI-C010: output\(\)/);
    expect(() => model()).toThrow(/LIPI-C010: model\(\)/);
  });

  it("rejects constructing a component with 'new' when it declares inputs", () => {
    @Component({ template: '' })
    class C {
      a = input(0);
    }
    expect(() => new C()).toThrow(/LIPI-C010/);
  });

  it('rejects inputs that are not assigned directly to a field', () => {
    @Component({ template: '' })
    class Hidden {
      group = { a: input(0) };
    }
    expect(() => createComponentInstance(Hidden)).toThrow(/LIPI-C012/);
  });

  it('rejects duplicate public names', () => {
    @Component({ template: '' })
    class DupInput {
      a = input(0);
      b = input(0, { alias: 'a' });
    }
    expect(() => createComponentInstance(DupInput)).toThrow(
      "LIPI-C015: 'DupInput' declares more than one input named 'a'.",
    );

    @Component({ template: '' })
    class DupOutput {
      value = model(0);
      valueChange = output<number>();
    }
    expect(() => createComponentInstance(DupOutput)).toThrow(
      /more than one output named 'valueChange'/,
    );
  });

  it('rejects invalid aliases', () => {
    @Component({ template: '' })
    class C {
      a = input(0, { alias: 'has space' });
    }
    expect(() => createComponentInstance(C)).toThrow(/LIPI-C018/);
  });

  it('includes inputs declared in a base class', () => {
    class Base {
      id = input(0);
    }
    @Component({ template: '' })
    class Derived extends Base {
      name = input('');
    }
    const ref = createComponentInstance(Derived, { inputs: { id: 7, name: 'x' } });
    expect(ref.instance.id()).toBe(7);
    expect(ref.inputNames).toEqual(['id', 'name']);
  });
});

describe('dependency injection in components', () => {
  it('runs construction in an injection context of the component injector', () => {
    @Injectable({ providedIn: 'root' })
    class Clock {
      now = () => 42;
    }
    const TITLE = new InjectionToken<string>('TITLE');
    @Component({ template: '', providers: [{ provide: TITLE, useValue: 'From providers' }] })
    class WithDeps {
      clock = inject(Clock);
      title = inject(TITLE);
      injector = inject(Injector);
    }
    const ref = createComponentInstance(WithDeps);
    expect(ref.instance.clock.now()).toBe(42);
    expect(ref.instance.title).toBe('From providers');
    expect(ref.instance.injector).toBe(ref.injector);
  });

  it('chains to a parent injector', () => {
    const VALUE = new InjectionToken<string>('VALUE');
    const parent = createEnvironmentInjector([{ provide: VALUE, useValue: 'app' }], null, {
      isRoot: true,
    });
    @Component({ template: '' })
    class Child {
      value = inject(VALUE);
    }
    expect(createComponentInstance(Child, { injector: parent }).instance.value).toBe('app');
  });

  it('does not allow inject() in lifecycle hooks', () => {
    @Injectable({ providedIn: 'root' })
    class Svc {}
    @Component({ template: '' })
    class Late {
      ngOnInit() {
        inject(Svc);
      }
    }
    expect(() => createComponentInstance(Late)).toThrow(/LIPI-DI003/);
  });

  it('disposes effects, then runs ngOnDestroy, DestroyRef callbacks and component-provided services', () => {
    const log: string[] = [];
    class LocalService {
      ngOnDestroy() {
        log.push('service ngOnDestroy');
      }
    }
    @Component({ template: '', providers: [LocalService] })
    class Owner {
      service = inject(LocalService);
      e = effect((onCleanup) => {
        onCleanup(() => log.push('effect cleanup'));
      });
      constructor() {
        inject(DestroyRef).onDestroy(() => log.push('DestroyRef'));
      }
      ngOnDestroy() {
        log.push('component ngOnDestroy');
      }
    }
    const ref = createComponentInstance(Owner);
    ref.destroy();
    expect(log).toEqual([
      'effect cleanup',
      'component ngOnDestroy',
      'DestroyRef',
      'service ngOnDestroy',
    ]);
    expect(ref.injector.destroyed).toBe(true);
  });

  it('destroys child components before their parent and the services it provides', () => {
    const log: string[] = [];
    const store = signal(0);
    class Svc {
      ngOnDestroy() {
        log.push('Svc.ngOnDestroy');
      }
    }
    @Component({ template: '' })
    class Child {
      svc = inject(Svc);
      e = effect(() => {
        log.push(`child effect ${String(store())}`);
      });
      ngOnDestroy() {
        log.push(`Child.ngOnDestroy (Svc alive: ${String(this.svc instanceof Svc)})`);
      }
    }
    @Component({ template: '', providers: [Svc] })
    class Parent {
      ngOnDestroy() {
        store.set(99);
        log.push('Parent.ngOnDestroy');
      }
    }
    const parent = createComponentInstance(Parent);
    createComponentInstance(Child, { parentOwner: parent.owner, injector: parent.injector });
    log.length = 0;
    parent.destroy();
    expect(log).toEqual([
      'Child.ngOnDestroy (Svc alive: true)',
      'Parent.ngOnDestroy',
      'Svc.ngOnDestroy',
    ]);
  });

  it('destroys the injector when creation fails', () => {
    const destroyed = vi.fn();
    class LocalService {
      ngOnDestroy = destroyed;
    }
    @Component({ template: '', providers: [LocalService] })
    class Broken {
      s = inject(LocalService);
      constructor() {
        throw new Error('boom');
      }
    }
    expect(() => createComponentInstance(Broken)).toThrow('boom');
    expect(destroyed).toHaveBeenCalledTimes(1);
  });

  it("rejects non-array 'providers'", () => {
    expect(() => {
      @Component({ template: '', providers: {} as never })
      class Bad {}
      return Bad;
    }).toThrow("'providers' must be an array");
  });
});

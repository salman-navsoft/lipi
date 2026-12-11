import { describe, expect, it } from 'vitest';
import { signal } from '@lipi-js/reactivity';
import { keyMatches, sanitizeUrl, str, twoWaySet, unwrap } from './index.js';

const key = (
  k: string,
  mods: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey', boolean>> = {},
): Event =>
  ({
    key: k,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...mods,
  }) as unknown as Event;

describe('runtime helpers', () => {
  it('str() renders null/undefined as empty', () => {
    expect([str(null), str(undefined), str(0), str(false), str('x')]).toEqual([
      '',
      '',
      '0',
      'false',
      'x',
    ]);
  });

  it.each<[string[], Event, boolean]>([
    [['enter'], key('Enter'), true],
    [['enter'], key('Enter', { shiftKey: true }), false],
    [['shift', 'enter'], key('Enter', { shiftKey: true }), true],
    [['control', 'k'], key('k', { ctrlKey: true }), true],
    [['ctrl', 'k'], key('K', { ctrlKey: true }), true],
    [['esc'], key('Escape'), true],
    [['space'], key(' '), true],
    [['shift'], key('Shift', { shiftKey: true }), true],
    [['a', 'b'], key('a'), false],
  ])('keyMatches(%j)', (mods, event, expected) => {
    expect(keyMatches(event, mods)).toBe(expected);
  });

  it.each([
    ['https://x.y/', 'https://x.y/'],
    ['/relative', '/relative'],
    ['mailto:a@b.c', 'mailto:a@b.c'],
    ['data:image/png;base64,AA', 'data:image/png;base64,AA'],
    ['javascript:alert(1)', 'unsafe:javascript:alert(1)'],
    ['  JaVaScRiPt:x', 'unsafe:  JaVaScRiPt:x'],
    ['java\tscript:x', 'unsafe:java\tscript:x'],
    ['vbscript:x', 'unsafe:vbscript:x'],
    ['data:text/html,<b>', 'unsafe:data:text/html,<b>'],
  ])('sanitizeUrl(%j)', (input, output) => {
    expect(sanitizeUrl(input)).toBe(output);
  });

  it('sanitizeUrl keeps null/undefined', () => {
    expect(sanitizeUrl(null)).toBeNull();
    expect(sanitizeUrl(undefined)).toBeUndefined();
  });

  it('unwrap/twoWaySet handle signals and plain values', () => {
    const s = signal(1);
    expect(unwrap(s)).toBe(1);
    expect(unwrap(2)).toBe(2);
    twoWaySet(
      s,
      () => {
        throw new Error('should not assign');
      },
      5,
    );
    expect(s()).toBe(5);
    let plain = 0;
    twoWaySet(plain, (v) => (plain = v as number), 7);
    expect(plain).toBe(7);
  });
});

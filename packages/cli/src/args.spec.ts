import { describe, expect, it } from 'vitest';
import { describeOptions, parseArgs, UsageError, type OptionSpecs } from './args.js';
import { checkName, checkPackageName, camelCase, kebab, pascal } from './names.js';

const specs: OptionSpecs = {
  force: { type: 'boolean', alias: 'f', description: 'Force' },
  port: { type: 'number', alias: 'p', description: 'Port' },
  style: { type: 'string', choices: ['a', 'b'], description: 'Style' },
  'out-dir': { type: 'string', description: 'Out' },
  secret: { type: 'string', hidden: true, description: 'Hidden' },
};

describe('parseArgs', () => {
  it('parses positionals, flags, values, negation, aliases and --', () => {
    expect(
      parseArgs(['x', '--force', '--port', '80', '--out-dir=dist', 'y', '--', '--raw', 'z'], specs),
    ).toEqual({
      positionals: ['x', 'y'],
      options: { force: true, port: 80, outDir: 'dist' },
      rest: ['--raw', 'z'],
    });
    expect(parseArgs(['--no-force', '-p', '3', '--force=false'], specs).options).toEqual({
      force: false,
      port: 3,
    });
  });

  it('reports mistakes clearly', () => {
    const fails = (argv: string[], message: RegExp): void => {
      expect(() => parseArgs(argv, specs)).toThrow(UsageError);
      expect(() => parseArgs(argv, specs)).toThrow(message);
    };
    fails(['--nope'], /Unknown option '--nope'/);
    fails(['-x'], /Unknown option '-x'/);
    fails(['--port'], /needs a value/);
    fails(['--port', '--force'], /needs a value/);
    fails(['--port', 'abc'], /must be a number/);
    fails(['--style', 'c'], /must be one of a, b/);
    fails(['--force=maybe'], /takes no value/);
    fails(['--no-port'], /Unknown option '--no-port'/);
  });

  it('describes visible options', () => {
    const text = describeOptions(specs);
    expect(text).toContain('-f, --force');
    expect(text).toContain('--style <a|b>');
    expect(text).toContain('-p, --port <n>');
    expect(text).not.toContain('secret');
  });
});

describe('names', () => {
  it('converts between cases', () => {
    expect(kebab('UserProfile')).toBe('user-profile');
    expect(kebab('user profile card')).toBe('user-profile-card');
    expect(pascal('user-profile')).toBe('UserProfile');
    expect(camelCase('user-profile')).toBe('userProfile');
    expect(pascal('HTTPError2')).toBe('Httperror2');
  });

  it('validates names', () => {
    expect(() => {
      checkName('user-card', 'component');
    }).not.toThrow();
    expect(() => {
      checkName('1card', 'component');
    }).toThrow(/not a valid component name/);
    expect(() => {
      checkName('../x', 'component');
    }).toThrow();
    expect(() => {
      checkPackageName('My App');
    }).toThrow(/not a valid project name/);
    expect(() => {
      checkPackageName('my-app');
    }).not.toThrow();
  });
});

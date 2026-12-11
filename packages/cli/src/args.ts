/**
 * A small argument parser: positionals, `--flag`, `--no-flag`,
 * `--name value`, `--name=value`, short aliases, and `--` to pass the rest
 * through unchanged. Unknown options are errors.
 */

export interface OptionSpec {
  readonly type: 'boolean' | 'string' | 'number';
  readonly alias?: string;
  readonly description: string;
  /** For string options: the allowed values. */
  readonly choices?: readonly string[];
  /** Not shown in help (for tests and tooling). */
  readonly hidden?: boolean;
}

export type OptionSpecs = Readonly<Record<string, OptionSpec>>;

export interface ParsedArgs {
  readonly positionals: string[];
  readonly options: Record<string, string | number | boolean>;
  /** Everything after `--`. */
  readonly rest: string[];
}

export class UsageError extends Error {
  override readonly name = 'UsageError';
}

const camel = (name: string): string =>
  name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

export function parseArgs(argv: readonly string[], specs: OptionSpecs): ParsedArgs {
  const positionals: string[] = [];
  const options: Record<string, string | number | boolean> = {};
  const byAlias = new Map(
    Object.entries(specs).flatMap(([name, spec]) => (spec.alias ? [[spec.alias, name]] : [])),
  );
  let i = 0;
  const value = (
    name: string,
    spec: OptionSpec,
    inline: string | undefined,
  ): string | number | boolean => {
    if (spec.type === 'boolean') {
      if (inline === undefined) return true;
      if (inline === 'true' || inline === 'false') return inline === 'true';
      throw new UsageError(`--${name} takes no value (or true/false), got '${inline}'.`);
    }
    let raw = inline;
    if (raw === undefined) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('-'))
        throw new UsageError(`--${name} needs a value.`);
      raw = next;
      i++;
    }
    if (spec.type === 'number') {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new UsageError(`--${name} must be a number, got '${raw}'.`);
      return n;
    }
    if (spec.choices && !spec.choices.includes(raw)) {
      throw new UsageError(`--${name} must be one of ${spec.choices.join(', ')}; got '${raw}'.`);
    }
    return raw;
  };
  for (; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === '--') return { positionals, options, rest: argv.slice(i + 1) };
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      let name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      const inline = eq === -1 ? undefined : arg.slice(eq + 1);
      let negated = false;
      if (!(name in specs) && name.startsWith('no-') && specs[name.slice(3)]?.type === 'boolean') {
        name = name.slice(3);
        negated = true;
      }
      const spec = specs[name];
      if (spec === undefined) throw new UsageError(`Unknown option '--${name}'.`);
      options[camel(name)] = negated ? false : value(name, spec, inline);
    } else if (arg.startsWith('-') && arg.length > 1) {
      const name = byAlias.get(arg.slice(1));
      if (name === undefined) throw new UsageError(`Unknown option '${arg}'.`);
      options[camel(name)] = value(name, specs[name] as OptionSpec, undefined);
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, options, rest: [] };
}

/** Help text for options. */
export function describeOptions(specs: OptionSpecs): string {
  const rows = Object.entries(specs)
    .filter(([, s]) => s.hidden !== true)
    .map(([name, s]) => {
      const flag = `${s.alias ? `-${s.alias}, ` : '    '}--${name}${s.type === 'boolean' ? '' : ` <${s.choices ? s.choices.join('|') : s.type === 'number' ? 'n' : 'value'}>`}`;
      return [flag, s.description] as const;
    });
  const width = Math.max(0, ...rows.map(([f]) => f.length));
  return rows.map(([f, d]) => `  ${f.padEnd(width)}  ${d}`).join('\n');
}

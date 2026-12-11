/**
 * Classifies element attributes by syntax: text, `[prop]`, `[attr.x]`,
 * `[class.x]`, `[style.x.unit]`, `(event)`, `[(twoWay)]`, `#ref`, `*structural`.
 */
import type {
  BoundAttribute,
  BoundEvent,
  Reference,
  StructuralAttribute,
  TextAttribute,
  TwoWayBinding,
} from '@lipi-js/compiler-ast';
import { span } from '@lipi-js/compiler-ast';
import { Code, type DiagnosticSink } from './diagnostics.js';
import { parseExpression } from './expression-parser.js';
import { parseInterpolation } from './interpolation.js';
import type { Token } from './lexer.js';
import { parseMicrosyntax } from './microsyntax.js';
import { IDENTIFIER, verbatim, type DecodedText } from './text.js';

export type ClassifiedAttribute =
  TextAttribute | BoundAttribute | BoundEvent | TwoWayBinding | Reference | StructuralAttribute;

type AttributeToken = Extract<Token, { type: 'Attribute' }>;

const NAME = /^[A-Za-z_$@][\w$.:@-]*$/;

function requireValue(tok: AttributeToken, sink: DiagnosticSink, what: string): DecodedText | null {
  if (tok.value === null || tok.value.text.trim() === '') {
    sink.error(Code.InvalidBinding, `${what} '${tok.name}' requires a value.`, tok.span);
    return null;
  }
  return tok.value;
}

/** Returns `null` if the attribute is invalid (a diagnostic has been reported). */
export function classifyAttribute(
  tok: AttributeToken,
  sink: DiagnosticSink,
): ClassifiedAttribute | null {
  const { name, nameSpan } = tok;
  const valueSpan = tok.valueSpan ?? span(tok.span.end, tok.span.end);
  const bracketed = (open: string, close: string): string | null =>
    name.startsWith(open) && name.endsWith(close) && name.length >= open.length + close.length
      ? name.slice(open.length, name.length - close.length)
      : null;

  // [(name)] — two-way
  const twoWay = bracketed('[(', ')]');
  if (twoWay !== null) {
    if (!NAME.test(twoWay)) {
      sink.error(Code.InvalidBinding, `Invalid two-way binding name '${name}'.`, nameSpan);
      return null;
    }
    const value = requireValue(tok, sink, 'Two-way binding');
    if (value === null) return null;
    const expr = parseExpression(value, 'binding', sink);
    if (
      expr.kind !== 'Empty' &&
      !((expr.kind === 'PropertyRead' || expr.kind === 'KeyedRead') && !expr.optional)
    ) {
      sink.error(
        Code.InvalidBinding,
        `The target of two-way binding '${name}' must be a property or signal (e.g. 'value' or 'user.name').`,
        expr.span,
      );
    }
    return {
      kind: 'TwoWayBinding',
      name: twoWay,
      value: expr,
      span: tok.span,
      nameSpan,
      valueSpan,
    };
  }

  // [target] — property, attribute, class, style
  const property = bracketed('[', ']');
  if (property !== null) {
    const value = requireValue(tok, sink, 'Property binding');
    if (value === null) return null;
    const expr = parseExpression(value, 'binding', sink);
    const make = (
      type: BoundAttribute['type'],
      bindingName: string,
      unit: string | null,
    ): BoundAttribute => ({
      kind: 'BoundAttribute',
      type,
      name: bindingName,
      unit,
      value: expr,
      span: tok.span,
      nameSpan,
      valueSpan,
    });
    if (property === 'class') return make('classMap', '', null);
    if (property === 'style') return make('styleMap', '', null);
    const dot = property.indexOf('.');
    const prefix = dot === -1 ? '' : property.slice(0, dot);
    const rest = dot === -1 ? '' : property.slice(dot + 1);
    if (prefix === 'attr' || prefix === 'class') {
      if (rest === '' || !NAME.test(rest)) {
        sink.error(
          Code.InvalidBinding,
          `Invalid ${prefix} binding '${name}': expected a name after '${prefix}.'.`,
          nameSpan,
        );
        return null;
      }
      return make(prefix === 'attr' ? 'attribute' : 'class', rest, null);
    }
    if (prefix === 'style') {
      const parts = rest.split('.');
      if (parts.length > 2 || parts[0] === '' || parts.some((p) => !/^[A-Za-z-][\w-]*$/.test(p))) {
        sink.error(
          Code.InvalidBinding,
          `Invalid style binding '${name}': expected [style.property] or [style.property.unit].`,
          nameSpan,
        );
        return null;
      }
      return make('style', parts[0] as string, parts[1] ?? null);
    }
    if (!NAME.test(property) || property.includes('.')) {
      sink.error(Code.InvalidBinding, `Invalid property binding '${name}'.`, nameSpan);
      return null;
    }
    return make('property', property, null);
  }

  // (event) — event binding
  const event = bracketed('(', ')');
  if (event !== null) {
    let target: BoundEvent['target'] = null;
    let eventName = event;
    const colon = event.indexOf(':');
    if (colon !== -1) {
      const scope = event.slice(0, colon);
      if (scope !== 'window' && scope !== 'document') {
        sink.error(
          Code.InvalidBinding,
          `Unknown event target '${scope}' in '${name}'. Use 'window:' or 'document:'.`,
          nameSpan,
        );
        return null;
      }
      target = scope;
      eventName = event.slice(colon + 1);
    }
    const [base, ...modifiers] = eventName.split('.');
    if (
      base === undefined ||
      !/^[A-Za-z_$@][\w$-]*$/.test(base) ||
      modifiers.some((m) => m === '')
    ) {
      sink.error(Code.InvalidBinding, `Invalid event binding '${name}'.`, nameSpan);
      return null;
    }
    const value = requireValue(tok, sink, 'Event binding');
    if (value === null) return null;
    const handler = parseExpression(value, 'action', sink);
    return {
      kind: 'BoundEvent',
      name: base,
      target,
      modifiers,
      handler,
      span: tok.span,
      nameSpan,
      valueSpan,
    };
  }

  if (name.startsWith('[') || name.startsWith('(') || name.endsWith(']') || name.endsWith(')')) {
    sink.error(Code.InvalidBinding, `Malformed binding '${name}': check the brackets.`, nameSpan);
    return null;
  }

  // #ref
  if (name.startsWith('#')) {
    const refName = name.slice(1);
    if (!IDENTIFIER.test(refName)) {
      sink.error(
        Code.InvalidBinding,
        `Invalid reference name '${name}': must be an identifier.`,
        nameSpan,
      );
      return null;
    }
    const value = tok.value?.text.trim() ?? '';
    if (value !== '' && !IDENTIFIER.test(value)) {
      sink.error(
        Code.InvalidBinding,
        `Invalid exportAs name '${value}' for reference '${name}'.`,
        valueSpan,
      );
      return null;
    }
    return { kind: 'Reference', name: refName, value, span: tok.span, nameSpan };
  }

  // *structural
  if (name.startsWith('*')) {
    const dirName = name.slice(1);
    if (!IDENTIFIER.test(dirName)) {
      sink.error(Code.InvalidBinding, `Invalid structural directive '${name}'.`, nameSpan);
      return null;
    }
    const syntax = parseMicrosyntax(dirName, tok.value ?? verbatim('', tok.span.end), sink);
    return {
      kind: 'StructuralAttribute',
      name: dirName,
      value: tok.value?.text ?? '',
      span: tok.span,
      nameSpan,
      valueSpan: tok.valueSpan,
      inputs: syntax.inputs,
      variables: syntax.variables,
    };
  }

  // Plain attribute, possibly interpolated: title="Hello {{ name }}"
  if (tok.value !== null && tok.value.text.includes('{{')) {
    const interpolation = parseInterpolation(tok.value, sink);
    if (interpolation !== null) {
      return {
        kind: 'BoundAttribute',
        type: 'property',
        name,
        unit: null,
        value: interpolation,
        span: tok.span,
        nameSpan,
        valueSpan,
      };
    }
  }
  return {
    kind: 'TextAttribute',
    name,
    value: tok.value?.text ?? '',
    span: tok.span,
    nameSpan,
    valueSpan: tok.valueSpan,
  };
}

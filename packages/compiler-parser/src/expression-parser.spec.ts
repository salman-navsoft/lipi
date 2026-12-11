import { describe, expect, it } from 'vitest';
import { parseExpression, type ExpressionMode } from './index.js';
import { printExpr } from './test-utils.js';

function ok(source: string, mode: ExpressionMode = 'binding'): string {
  const { ast, diagnostics } = parseExpression(source, mode);
  expect(diagnostics, `diagnostics for ${source}`).toEqual([]);
  return printExpr(ast);
}

function err(source: string, mode: ExpressionMode = 'binding') {
  const { ast, diagnostics } = parseExpression(source, mode);
  expect(diagnostics, `expected exactly one error for ${source}`).toHaveLength(1);
  expect(ast.kind).toBe('Empty');
  return diagnostics[0] as (typeof diagnostics)[number];
}

describe('expressions: literals and primaries', () => {
  it.each([
    ['42', '42'],
    ['3.25', '3.25'],
    ['.5', '0.5'],
    ['1e3', '1000'],
    ['0xff', '255'],
    ["'single'", '"single"'],
    ['"double"', '"double"'],
    ["'esc\\n\\t\\'\\\\'", JSON.stringify("esc\n\t'\\")],
    ["'\\u0041\\x42\\u{1F600}'", JSON.stringify('AB😀')],
    ['true', 'true'],
    ['false', 'false'],
    ['null', 'null'],
    ['undefined', 'undefined'],
    ['this', 'this'],
    ['this.title', 'this.title'],
    ['[1, a, "b"]', '[1, a, "b"]'],
    ['[1, 2,]', '[1, 2]'],
    ['[]', '[]'],
    ["{a: 1, 'b-c': x, d}", '{a: 1, "b-c": x, d: d}'],
    ['{}', '{}'],
    ['{null: 1, 2: x}', '{null: 1, 2: x}'],
  ])('%s', (source, printed) => {
    expect(ok(source)).toBe(printed);
  });
});

describe('expressions: member access and calls', () => {
  it.each([
    ['a.b.c', 'a.b.c'],
    ['a?.b', 'a?.b'],
    ['a?.[0]', 'a?.[0]'],
    ['a?.()', 'a?.()'],
    ['a[b][c]', 'a[b][c]'],
    ['a.b()', 'a.b()'],
    ['count()', 'count()'],
    ['f(a, b + 1)', 'f(a, (b + 1))'],
    ['f(a,)', 'f(a)'],
    ['a.b!.c', 'a.b!.c'],
    ['user()!.name', 'user()!.name'],
    ['a.true', 'a.true'],
    ['items().filter(x => x.done)', 'items().filter(((x) => x.done))'],
    ['list.map((a, b) => a + b)', 'list.map(((a, b) => (a + b)))'],
    ['f(() => 1)', 'f((() => 1))'],
  ])('%s', (source, printed) => {
    expect(ok(source)).toBe(printed);
  });
});

describe('expressions: operator precedence', () => {
  it.each([
    ['a + b * c', '(a + (b * c))'],
    ['a * b + c', '((a * b) + c)'],
    ['a - b - c', '((a - b) - c)'],
    ['a ** b ** c', '(a ** (b ** c))'],
    ['-a ** 2', '((-a) ** 2)'],
    ['!a && b || c', '(((!a) && b) || c)'],
    ['a || b && c', '(a || (b && c))'],
    ['a ?? b', '(a ?? b)'],
    ['a == b != c', '((a == b) != c)'],
    ['a === b && c !== d', '((a === b) && (c !== d))'],
    ['a < b == c >= d', '((a < b) == (c >= d))'],
    ['a % b / c', '((a % b) / c)'],
    ['a ? b : c ? d : e', '(a ? b : (c ? d : e))'],
    ['a ? b ? c : d : e', '(a ? (b ? c : d) : e)'],
    ['count() > 10', '(count() > 10)'],
    ['typeof x === "string"', '((typeof x) === "string")'],
    ['!!a', '(!(!a))'],
    ['-(a + b)', '(-(a + b))'],
    ['a?.5:1', '(a ? 0.5 : 1)'],
  ])('%s', (source, printed) => {
    expect(ok(source)).toBe(printed);
  });
});

describe('expressions: pipes (binding mode)', () => {
  it.each([
    ['price | currency', '(price | currency)'],
    ["d | date:'short'", '(d | date:"short")'],
    ['a | p:1:b', '(a | p:1:b)'],
    ['a | p1 | p2', '((a | p1) | p2)'],
    ['a ? b : c | p', '((a ? b : c) | p)'],
    ['(a | p) + 1', '((a | p) + 1)'],
    ['f(a | p)', 'f((a | p))'],
    ['a | p:(b ? c : d)', '(a | p:(b ? c : d))'],
  ])('%s', (source, printed) => {
    expect(ok(source)).toBe(printed);
  });
});

describe('expressions: actions', () => {
  it.each([
    ['increment()', 'increment()'],
    ['count = count + 1', '(count = (count + 1))'],
    ['a.b = c', '(a.b = c)'],
    ['a[0] = c', '(a[0] = c)'],
    ['a = b = 1', '(a = (b = 1))'],
    ['save(); close()', 'save(); close()'],
    ['save();', 'save()'],
    ['onInput($event)', 'onInput($event)'],
    ['items.forEach(i => i.done = true)', 'items.forEach(((i) => (i.done = true)))'],
  ])('%s', (source, printed) => {
    expect(ok(source, 'action')).toBe(printed);
  });
});

describe('expressions: spans', () => {
  it('records absolute spans for every node', () => {
    const { ast } = parseExpression('user?.name | upper');
    expect(ast.kind).toBe('Pipe');
    if (ast.kind !== 'Pipe') return;
    expect(ast.span).toEqual({ start: 0, end: 18 });
    expect(ast.nameSpan).toEqual({ start: 13, end: 18 });
    expect(ast.input.span).toEqual({ start: 0, end: 10 });
    if (ast.input.kind !== 'PropertyRead') return;
    expect(ast.input.nameSpan).toEqual({ start: 6, end: 10 });
    expect(ast.input.receiver?.span).toEqual({ start: 0, end: 4 });
  });

  it('excludes surrounding whitespace', () => {
    const { ast } = parseExpression('   a + b   ');
    expect(ast.span).toEqual({ start: 3, end: 8 });
  });
});

describe('expressions: errors', () => {
  it.each([
    ['', 'LIPI-1307', 'empty', 0, 0],
    ['   ', 'LIPI-1307', 'empty', 0, 3],
    ['a +', 'LIPI-1301', 'Unexpected end of expression', 3, 3],
    ['a b', 'LIPI-1301', "Unexpected token 'b'", 2, 3],
    ['(a', 'LIPI-1301', "Expected ')'", 2, 2],
    ['a ? b', 'LIPI-1301', "Expected ':'", 5, 5],
    ['a.', 'LIPI-1301', "Expected a property name after '.'", 2, 2],
    ['a = 1', 'LIPI-1303', 'cannot contain assignments', 2, 3],
    ['a; b', 'LIPI-1301', "multiple statements (';')", 1, 2],
    ['a, b', 'LIPI-1302', 'comma operator', 1, 2],
    ['new Foo()', 'LIPI-1302', "'new' is not supported", 0, 3],
    ['a in b', 'LIPI-1302', "'in' is not supported", 2, 4],
    ['`x${y}`', 'LIPI-1302', 'Template literals', 0, 1],
    ['#priv', 'LIPI-1302', 'Private names', 0, 1],
    ['a++', 'LIPI-1302', "Increment ('++')", 1, 3],
    ['[...a]', 'LIPI-1302', 'Spread syntax', 1, 4],
    ['a & b', 'LIPI-1302', "did you mean '&&'", 2, 3],
    ['x => x', 'LIPI-1306', 'only allowed as function call arguments', 0, 1],
    ['(x) => x', 'LIPI-1306', 'only allowed as function call arguments', 0, 1],
    ['f(x => { return x })', 'LIPI-1302', 'block body', 7, 8],
    ['f((a, a) => a)', 'LIPI-1301', "Duplicate parameter name 'a'", 6, 7],
    ['f($$ctx => x)', 'LIPI-1302', "names starting with '$$' are reserved", 2, 7],
    ["'abc", 'LIPI-1308', 'Unterminated string', 0, 4],
    ['a ~ b', 'LIPI-1309', "Unexpected character '~'", 2, 3],
    ['1abc', 'LIPI-1309', "Invalid number '1abc'", 0, 4],
    ['[1,,2]', 'LIPI-1302', 'Array holes', 3, 4],
    ['{a: }', 'LIPI-1301', "Unexpected token '}'", 4, 5],
    ['{"a"}', 'LIPI-1301', "Expected ':' after property name 'a'", 4, 5],
    ['a |', 'LIPI-1301', "Expected a pipe name after '|'", 3, 3],
  ])('%j → %s', (source, code, message, start, end) => {
    const d = err(source);
    expect(d.code).toBe(code);
    expect(d.message).toContain(message);
    expect(d.span).toEqual({ start, end });
  });

  it.each([
    ['a | p', 'LIPI-1304', 'Pipes are not allowed in event handlers'],
    ['a?.b = 1', 'LIPI-1305', 'Invalid assignment target'],
    ['f() = 1', 'LIPI-1305', 'Invalid assignment target'],
    ['a += 1', 'LIPI-1302', "write 'a = a + b'"],
    ['a;; b', 'LIPI-1301', "Unexpected ';'"],
  ])('action %j → %s', (source, code, message) => {
    const d = err(source, 'action');
    expect(d.code).toBe(code);
    expect(d.message).toContain(message);
  });

  it('hints how to fix assignments in bindings', () => {
    expect(err('a = 1').hint).toContain('event handlers');
  });
});

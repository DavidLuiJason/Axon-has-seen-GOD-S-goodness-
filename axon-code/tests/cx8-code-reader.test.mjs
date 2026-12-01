import test from 'node:test';
import assert from 'node:assert/strict';
import { readCode, languageFromName, summariseReport } from '../dist/reader/codeReader.js';
const codes = (r) => r.findings.map((f) => f.code);

test('AC1 language is chosen from the file name', () => {
  assert.equal(languageFromName('a.mjs'), 'javascript'); assert.equal(languageFromName('A.TSX'), 'typescript');
  assert.equal(languageFromName('x.json'), 'json'); assert.equal(languageFromName('s.css'), 'css'); assert.equal(languageFromName('i.htm'), 'html'); assert.equal(languageFromName('notes.txt'), null);
});
test('AC1 clean JavaScript produces no proven problems, and still states its limits', () => {
  const r = readCode('javascript', "import { a } from './a.js';\nexport function run(x) {\n  const y = a(x);\n  return y + `${x}-${y}`;\n}\n");
  assert.deepEqual(r.findings.filter((f) => f.label === 'CHECKED'), []);
  assert.ok(r.limits.length >= 2);
  assert.ok(r.outline.some((o) => o.kind === 'function' && o.name === 'run' && o.line === 2));
  assert.ok(r.outline.some((o) => o.kind === 'import'));
});
test('AC1 mismatched, extra and unclosed brackets give line and column and are CHECKED', () => {
  const r = readCode('javascript', "function f() {\n  if (x) [1, 2);\n}\n");
  const mm = r.findings.find((f) => f.code === 'MISMATCHED_BRACKET'); assert.ok(mm); assert.equal(mm.line, 2); assert.equal(mm.label, 'CHECKED');
  assert.ok(codes(readCode('javascript', 'let a = 1);')).includes('EXTRA_CLOSER'));
  const u = readCode('javascript', 'function g() {\n  return 1;\n');
  assert.ok(u.findings.some((f) => f.code === 'UNCLOSED_BRACKET' && f.line === 1 && f.column === 14));
});
test('AC1 strings, comments, templates and regular expressions do not fake brackets', () => {
  const src = "const s = '(' + \"[\" + `{${1 + 2}}`;\n// ) ] }\n/* ( */\nconst re = /[()]+\\//g;\nconst d = 4 / 2;\nconsole.log(s, re, d);\n";
  assert.deepEqual(readCode('javascript', src).findings.filter((f) => f.label === 'CHECKED'), []);
});
test('AC1 unclosed string, template and block comment are found', () => {
  assert.ok(codes(readCode('javascript', "const a = 'abc;\nconst b = 2;")).includes('UNCLOSED_STRING'));
  assert.ok(codes(readCode('javascript', 'const a = `abc')).includes('UNCLOSED_TEMPLATE'));
  assert.ok(codes(readCode('javascript', 'a();\n/* never closed')).includes('UNCLOSED_COMMENT'));
});
test('AC1 unused names and unreachable code are LIKELY, never CHECKED', () => {
  const r = readCode('javascript', "function f() {\n  const unused = 1;\n  return 2;\n  console.log('never');\n}\nf();\n");
  const unused = r.findings.find((f) => f.code === 'UNUSED_NAME'); const unreachable = r.findings.find((f) => f.code === 'UNREACHABLE_CODE');
  assert.ok(unused && unused.label === 'LIKELY' && unused.line === 2); assert.ok(unreachable && unreachable.label === 'LIKELY' && unreachable.line === 4);
});
test('AC1 NEGATIVE: exported names, used names and a return at the end of a block are not flagged', () => {
  const r = readCode('javascript', "export const keep = 1;\nfunction f(a) {\n  if (a) { return 1; }\n  switch (a) { case 1: return 2; default: return 3; }\n}\nf(keep);\n");
  assert.deepEqual(codes(r).filter((c) => c === 'UNUSED_NAME' || c === 'UNREACHABLE_CODE'), []);
});
test('AC1 TypeScript is read with the same engine (types are not checked and the limit says so)', () => {
  const r = readCode('typescript', "interface A { x: number }\nexport function f(a: A): number { return a.x; }\n");
  assert.deepEqual(r.findings.filter((f) => f.label === 'CHECKED'), []); assert.match(r.limits.join(' '), /type errors/);
});
test('AC1 JSON errors carry a position and valid JSON passes', () => {
  assert.deepEqual(readCode('json', '{"a": [1, 2, 3]}').findings, []);
  const r = readCode('json', '{\n  "a": 1,\n  "b": }\n'); assert.equal(r.findings[0].code, 'JSON_INVALID'); assert.ok(r.findings[0].line >= 1);
});
test('AC1 CSS: unclosed brace, extra closer, missing colon, missing semicolon', () => {
  assert.deepEqual(readCode('css', 'a { color: red; }\n/* ok { */\n.b::after { content: "}"; }').findings, []);
  assert.ok(codes(readCode('css', 'a { color: red;')).includes('UNCLOSED_BRACE'));
  assert.ok(codes(readCode('css', 'a { color: red; } }')).includes('EXTRA_CLOSER'));
  assert.ok(codes(readCode('css', 'a { color red; }')).includes('CSS_NO_COLON'));
  assert.ok(codes(readCode('css', 'a {\n  color: red\n  margin: 0;\n}')).includes('CSS_MISSING_SEMICOLON'));
});
test('AC1 HTML: unclosed and mismatched tags, duplicate id, image without alt; void tags, comments and scripts are fine', () => {
  assert.deepEqual(readCode('html', '<!-- <div> --><div id="a"><br><img src="x" alt="y"><script>if (1 < 2) { document.write("<b>"); }</script></div>').findings, []);
  assert.ok(codes(readCode('html', '<div><span></div>')).includes('UNCLOSED_TAG'));
  assert.ok(codes(readCode('html', '</p>')).includes('EXTRA_CLOSING_TAG'));
  assert.ok(codes(readCode('html', '<p id="a"></p><p id="a"></p>')).includes('DUPLICATE_ID'));
  assert.ok(codes(readCode('html', '<img src="x">')).includes('IMG_NO_ALT'));
  assert.ok(codes(readCode('html', '<!-- open')).includes('UNCLOSED_COMMENT'));
});
test('AC1 NEGATIVE: oversize source is refused, non-string input throws, findings are capped', () => {
  assert.equal(readCode('javascript', 'a'.repeat(1024 * 1024 + 1)).findings[0].code, 'SOURCE_TOO_LARGE');
  assert.throws(() => readCode('javascript', 42), TypeError);
  const many = readCode('javascript', ')'.repeat(500)); assert.equal(many.findings.length, 200); assert.equal(many.truncated, true);
});
test('AC1 the plain summary never claims correctness', () => {
  assert.match(summariseReport(readCode('javascript', 'const a = 1;\nexport { a };')), /does not prove the code is correct/);
  assert.match(summariseReport(readCode('javascript', 'f(')), /proven problem/);
});
test('AC1 MUTANT: a reader that ignores bracket mismatches is caught by the bracket test', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../dist/reader/codeReader.js', import.meta.url), 'utf8');
  const mutant = src.replace("else if (open.v !== pairs[t.v])", "else if (false)");
  assert.notEqual(mutant, src);
  const mod = await import('data:text/javascript;base64,' + Buffer.from(mutant).toString('base64'));
  assert.ok(!mod.readCode('javascript', 'function f() {\n  if (x) [1, 2);\n}\n').findings.some((f) => f.code === 'MISMATCHED_BRACKET'));
});

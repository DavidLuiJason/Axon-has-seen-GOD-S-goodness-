import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { linkProject, readTestReport, isTestFile } from '../dist/runner/projectRunner.js';
import { TEMPLATES } from '../dist/coder/templates.js';

async function execute(files, entries, mode = 'run', nonce = 'n1') {
  const linked = linkProject({ files: new Map(Object.entries(files)), entries, mode, compiler: ts, nonce });
  if (!linked.ok) return { linked, out: '', error: linked.problems[0].message };
  const out = []; const console = { log: (...a) => out.push(a.join(' ')) };
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  let error = '';
  try { await new AsyncFunction('console', 'readline', linked.script)(console, async () => null); } catch (e) { error = e.message; }
  return { linked, out: out.join('\n'), error };
}

test('imports across ES, TypeScript, CommonJS and JSON files run', async () => {
  const r = await execute({
    'main.ts': "import {add} from './lib/math';\nconst c = require('./c.cjs');\nimport data from './d.json';\nconst n: number = add(1,2);\nconsole.log(n, c.name, data.v);",
    'lib/math.ts': 'export const add = (a: number, b: number): number => a + b;',
    'c.cjs': "module.exports = { name: 'cjs' };", 'd.json': '{"v":7}'
  }, ['main.ts']);
  assert.equal(r.error, '');
  assert.equal(r.out, '3 cjs 7');
});
test('a runtime error names the original file and line, even after TypeScript removes lines', async () => {
  const r = await execute({ 'm.js': "import {f} from './t.ts';\nf();", 't.ts': "interface A {\n  x: number;\n}\n\nexport function f() {\n  throw new Error('boom');\n}" }, ['m.js']);
  assert.match(r.error, /boom \(t\.ts:6\)/);
});
test('a syntax error is reported with file and line and nothing runs', async () => {
  const r = await execute({ 'm.js': 'const a = 1;\nconst = 2;' }, ['m.js']);
  assert.equal(r.linked.ok, false);
  assert.equal(r.linked.problems[0].line, 2);
});
test('outside packages are refused by name', async () => {
  const r = await execute({ 'm.js': "require('lodash');" }, ['m.js']);
  assert.match(r.error, /"lodash" is not available/);
});
test('known-good passes and known-bad fails', async () => {
  const files = { 's.js': 'export const sum = (a,b) => a-b;', 's.test.js': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport {sum} from './s.js';\ntest('zero', () => assert.equal(sum(0,0), 0));\ntest('adds', () => assert.equal(sum(2,2), 4));" };
  const bad = readTestReport((await execute(files, ['s.test.js'], 'test')).out, 'n1');
  assert.deepEqual([bad.passed, bad.failed], [1, 1]);
  const good = readTestReport((await execute({ ...files, 's.js': 'export const sum = (a,b) => a+b;' }, ['s.test.js'], 'test')).out, 'n1');
  assert.deepEqual([good.passed, good.failed], [2, 0]);
});
test('a forged or missing report is never a pass', async () => {
  const forged = await execute({ 'x.test.js': 'console.log(\'__AXON_TEST_REPORT__guess {"passed":9,"failed":0}\'); return;' }, ['x.test.js'], 'test', 'secret');
  assert.equal(readTestReport('__AXON_TEST_REPORT__guess {"passed":9,"failed":0}', 'secret'), null);
  assert.equal(readTestReport(forged.out, 'secret')?.passed ?? 0, 0);
});
test('every shipped template passes its own tests in the phone runner', async () => {
  for (const template of TEMPLATES) {
    const files = template.generate({ matches: ['12', '5'], nonMatches: ['a'] }).files;
    const entries = Object.keys(files).filter(isTestFile);
    assert.ok(entries.length, 'template has a test file');
    const report = readTestReport((await execute(files, entries, 'test')).out, 'n1');
    assert.ok(report && report.passed > 0 && report.failed === 0, JSON.stringify(report));
  }
});

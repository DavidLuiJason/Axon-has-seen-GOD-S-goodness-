import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { generate, validateSpec, blocksCoder, normaliseExpected, BLOCKS } from '../dist/coder/blocks.js';
import { runCoderLoop } from '../dist/coder/coderLoop.js';
import { linkProject, readTestReport, isTestFile } from '../dist/runner/projectRunner.js';

async function sandboxRunner(files) {
  const entries = Object.keys(files).filter(isTestFile);
  const linked = linkProject({ files: new Map(Object.entries(files)), entries, mode: 'test', compiler: ts, nonce: 'z' });
  if (!linked.ok) return { ran: 1, passed: 0, failed: 1, output: linked.problems[0].message };
  const out = []; const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  await new AsyncFunction('console', 'readline', linked.script)({ log: (...a) => out.push(a.join(' ')) }, async () => null);
  const r = readTestReport(out.join('\n'), 'z');
  return r ? { ran: r.passed + r.failed, passed: r.passed, failed: r.failed, output: out.join('\n') } : { ran: 1, passed: 0, failed: 1, output: 'no report' };
}
const run = (spec) => runCoderLoop({ goal: spec.name, files: {}, template: { id: 'building-blocks', params: spec }, coder: blocksCoder, userApprovedRun: true, runner: { run: sandboxRunner } });
const base = { name: 'solve', joinWith: ', ' };

test('lines: trim, drop empty, keep matching, sort, unique, join', async () => {
  const r = await run({ ...base, source: 'lines', steps: [{ block: 'trim' }, { block: 'remove-empty' }, { block: 'contains', value: 'a' }, { block: 'unique' }, { block: 'sort' }], finish: 'join', exampleInput: ' pear\n\nfig\n apple\npear', expectedOutput: 'apple, pear' });
  assert.equal(r.works, true, r.message + JSON.stringify(r.steps));
});
test('numbers: filter, multiply, sum', async () => {
  const r = await run({ ...base, source: 'numbers', steps: [{ block: 'greater', value: '2' }, { block: 'multiply', value: '10' }], finish: 'sum', exampleInput: '1, 2, 3, 4', expectedOutput: '70' });
  assert.equal(r.works, true, r.message);
});
test('csv with quotes: keep rows, sort by column, pick a column', async () => {
  const r = await run({ ...base, source: 'csv', steps: [{ block: 'where-equals', value: 'city=Lagos' }, { block: 'sort-by', value: 'name' }, { block: 'pick', value: 'name' }], finish: 'list', exampleInput: 'name,city\n"Eze, A",Lagos\nBola,Abuja\nAda,Lagos\n', expectedOutput: '["Ada","Eze, A"]' });
  assert.equal(r.works, true, r.message);
});
test('json list, count', async () => {
  const r = await run({ ...base, source: 'json', steps: [{ block: 'take', value: '2' }], finish: 'count', exampleInput: '[5,6,7]', expectedOutput: '2' });
  assert.equal(r.works, true, r.message);
});
test('a wrong expectation fails, so the loop never claims it works', async () => {
  const r = await run({ ...base, source: 'numbers', steps: [], finish: 'sum', exampleInput: '1 2 3', expectedOutput: '7' });
  assert.equal(r.works, false); assert.equal(r.status, 'TESTS_FAILED');
});
test('steps that cannot fit, missing examples and bad names are refused with a reason', () => {
  const ok = { ...base, source: 'lines', steps: [], finish: 'list', exampleInput: 'a', expectedOutput: '["a"]' };
  assert.equal(validateSpec(ok), null);
  assert.match(validateSpec({ ...ok, steps: [{ block: 'multiply', value: '2' }] }), /does not fit/);
  assert.match(validateSpec({ ...ok, finish: 'sum' }), /need numbers/);
  assert.match(validateSpec({ ...ok, exampleInput: '' }), /example/);
  assert.match(validateSpec({ ...ok, name: 'Bad name' }), /name/);
  assert.match(validateSpec({ ...ok, steps: [{ block: 'contains' }] }), /needs a value/);
  assert.match(validateSpec({ ...ok, steps: [{ block: 'nope' }] }), /unknown step/);
});
test('quotes and code-like values cannot break out of the generated code', async () => {
  const evil = '"); throw new Error("pwned"); ("';
  const spec = { ...base, source: 'lines', steps: [{ block: 'contains', value: evil }], finish: 'count', exampleInput: 'a\nb', expectedOutput: '0' };
  assert.equal((await run(spec)).works, true);
  assert.ok(!generate(spec).files['solve.js'].includes('\n  throw new Error("pwned")'));
});
test('numbers input with something that is not a number fails clearly', async () => {
  const r = await run({ ...base, source: 'numbers', steps: [], finish: 'sum', exampleInput: '1 two 3', expectedOutput: '4' });
  assert.equal(r.works, false); assert.match(JSON.stringify(r.steps), /not a number/);
});
test('plain words as the expected answer are accepted as text', () => {
  assert.equal(normaliseExpected('[1,2]'), '[1,2]'); assert.equal(normaliseExpected('hello'), '"hello"');
});
test('every block works at least once on its own example', async () => {
  const ex = { trim: ['lines', ' a ', '["a"]'], 'remove-empty': ['lines', 'a\n\nb', '["a","b"]'], upper: ['lines', 'a', '["A"]'], lower: ['lines', 'A', '["a"]'], reverse: ['lines', 'a\nb', '["b","a"]'], unique: ['lines', 'a\na', '["a"]'], sort: ['lines', 'b\na', '["a","b"]'], 'not-contains': ['lines', 'a\nb', '["b"]', 'a'], contains: ['lines', 'a\nb', '["a"]', 'a'], take: ['lines', 'a\nb', '["a"]', '1'], greater: ['numbers', '1 5', '[5]', '2'], less: ['numbers', '1 5', '[1]', '2'], multiply: ['numbers', '2', '[6]', '3'], add: ['numbers', '2', '[5]', '3'] };
  for (const block of BLOCKS) {
    const e = ex[block.id]; if (!e) continue;
    const r = await run({ ...base, source: e[0], steps: [{ block: block.id, value: e[3] }], finish: 'list', exampleInput: e[1], expectedOutput: e[2] });
    assert.equal(r.works, true, `${block.id}: ${r.message} ${JSON.stringify(r.steps)}`);
  }
});

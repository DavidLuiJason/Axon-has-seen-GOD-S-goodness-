import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decideVerdict, summarise } from '../tools/verify-final-lib.mjs';
const cap = (id, status) => ({ id, status });
const reg = (...c) => ({ capabilities: c });
test('S5 a failing or missing Director summary is FAIL, never a pass', () => {
  assert.equal(decideVerdict({ status: 'FAIL' }, reg()).verdict, 'FAIL'); assert.equal(decideVerdict(null, reg()).verdict, 'FAIL');
});
test('S5 Node-only evidence can never rise above PASS_NODE_ONLY, even with zero browser rows listed as NOT RUN', () => {
  const r = decideVerdict({ status: 'PASS' }, reg(cap('code-reader', 'TESTED'), cap('javascript-browser-worker-run', 'NOT RUN')));
  assert.equal(r.verdict, 'PASS_NODE_ONLY'); assert.match(summarise(r), /1 of 1 browser capabilities are not TESTED/);
});
test('S5 BUILT is not TESTED: a browser row that is only BUILT keeps the verdict low', () => {
  assert.equal(decideVerdict({ status: 'PASS' }, reg(cap('x-browser-ui', 'BUILT'))).verdict, 'PASS_NODE_ONLY');
});
test('S5 all browser rows TESTED gives PASS_BROWSER; phone rows gate the last rung', () => {
  assert.equal(decideVerdict({ status: 'PASS' }, reg(cap('a-browser', 'TESTED'), cap('android-saf', 'NOT RUN'))).verdict, 'PASS_BROWSER');
  assert.equal(decideVerdict({ status: 'PASS' }, reg(cap('a-browser', 'TESTED'), cap('android-saf', 'TESTED'))).verdict, 'PASS_PHONE');
});
test('S5 an empty registry is not a pass for browser or phone', () => { assert.equal(decideVerdict({ status: 'PASS' }, reg()).verdict, 'PASS_NODE_ONLY'); });
test('S5 a BLOCKED clean install is reported in the reasons', () => { assert.ok(decideVerdict({ status: 'BLOCKED' }, reg(cap('a-browser', 'TESTED'))).reasons.some((r) => /clean install/.test(r))); });
test('S5 MUTANT: a ladder that counts BUILT as TESTED would wrongly pass the browser rung', async () => {
  const src = await readFile(new URL('../tools/verify-final-lib.mjs', import.meta.url), 'utf8');
  const mutant = src.replace("tested: list.filter((c) => c.status === 'TESTED').length", "tested: list.filter((c) => c.status === 'TESTED' || c.status === 'BUILT').length");
  assert.notEqual(mutant, src);
  const mod = await import('data:text/javascript;base64,' + Buffer.from(mutant).toString('base64'));
  assert.equal(mod.decideVerdict({ status: 'PASS' }, reg(cap('x-browser-ui', 'BUILT'))).verdict, 'PASS_BROWSER', 'the mutant lies; the real one does not');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runCoderLoop, validateProposal, noTests, NO_CODER_MESSAGE } from '../dist/coder/coderLoop.js';
import { templateCoder, listTemplates, TEMPLATES } from '../dist/coder/templates.js';
import { budgetFor, classifyTier, stepDown, describeBudget } from '../dist/resources/tierBudgets.js';

// A REAL runner: writes the files to a temp folder and runs node --test on them.
const realRunner = { async run(files) {
  const dir = mkdtempSync(join(tmpdir(), 'axoncoder-'));
  try {
    for (const [p, c] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), c); }
    const tests = Object.keys(files).filter((f) => f.endsWith('.test.mjs'));
    if (!tests.length) return { ran: 0, passed: 0, failed: 0, output: '' };
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--test', ...tests], { cwd: dir, encoding: 'utf8', timeout: 60000, env });
    const out = (r.stdout || '') + (r.stderr || '');
    const num = (k) => Number((new RegExp('# ' + k + ' (\\d+)').exec(out) || [0, 0])[1]);
    return { ran: num('tests'), passed: num('pass'), failed: num('fail'), output: out };
  } finally { rmSync(dir, { recursive: true, force: true }); }
} };
const base = { goal: 'make it', files: { 'README.md': 'mine' }, userApprovedRun: true, runner: realRunner };

test('CODER every shipped template passes its own tests under real node --test', async () => {
  const cases = [
    { id: 'csv-reader', params: {} }, { id: 'csv-reader', params: { delimiter: ';', header: false } }, { id: 'csv-reader', params: { delimiter: '\t' } },
    { id: 'date-format', params: { pattern: 'YYYY-MM-DD HH:mm' } }, { id: 'date-format', params: {} },
    { id: 'regex-from-examples', params: { matches: ['12', '345'], nonMatches: ['a1', ''] } }, { id: 'regex-from-examples', params: { matches: ['#ff00aa'], nonMatches: ['ff00aa', '#ff00a'] } }
  ];
  for (const template of cases) {
    const r = await runCoderLoop({ ...base, coder: templateCoder, template });
    assert.equal(r.status, 'TESTS_PASSED', JSON.stringify(template) + ' -> ' + r.message + (r.steps[0]?.output ?? '').slice(0, 400));
    assert.equal(r.works, true); assert.ok(r.steps[0].ran >= 2);
  }
  assert.equal(listTemplates().length, TEMPLATES.length);
});
test('CODER the original files are never changed, only a working copy is', async () => {
  const files = Object.freeze({ 'README.md': 'mine' });
  const r = await runCoderLoop({ ...base, files, coder: templateCoder, template: { id: 'csv-reader', params: {} } });
  assert.equal(files['README.md'], 'mine'); assert.ok(r.changedPaths.includes('csvReader.mjs')); assert.ok(!r.changedPaths.includes('README.md'));
});
test('CODER NEGATIVE: no coder says exactly what is missing and still reports nothing as working', async () => {
  const r = await runCoderLoop({ ...base, coder: null }); assert.equal(r.status, 'NO_CODER'); assert.equal(r.works, false); assert.equal(r.message, NO_CODER_MESSAGE);
});
test('CODER NEGATIVE: nothing runs without the owner pressing Run', async () => {
  const r = await runCoderLoop({ ...base, userApprovedRun: false, coder: templateCoder, template: { id: 'csv-reader', params: {} } });
  assert.equal(r.status, 'RUN_NOT_APPROVED'); assert.equal(r.steps.length, 0);
});
test('CODER NEGATIVE: an outside model is never contacted without permission', async () => {
  let called = 0; const outside = { id: 'outside', kind: 'outside-model', needsPermission: true, async propose() { called += 1; return { files: { 'a.mjs': 'x' }, note: '' }; } };
  const denied = await runCoderLoop({ ...base, coder: outside }); assert.equal(denied.status, 'PERMISSION_DENIED'); assert.equal(called, 0);
  const denied2 = await runCoderLoop({ ...base, coder: outside, permit: () => false }); assert.equal(denied2.status, 'PERMISSION_DENIED'); assert.equal(called, 0);
});
test('CODER NEGATIVE: unsafe or oversized proposals are refused before anything is applied', async () => {
  for (const files of [{ '../evil.mjs': 'x' }, { '/abs.mjs': 'x' }, { 'a\\b.mjs': 'x' }, { 'a//b.mjs': 'x' }, {}, { 'big.mjs': 'x'.repeat(256 * 1024 + 1) }]) {
    assert.ok(validateProposal(files), JSON.stringify(Object.keys(files)));
    const c = { id: 'bad', kind: 'on-device', needsPermission: false, async propose() { return { files, note: '' }; } };
    const r = await runCoderLoop({ ...base, coder: c }); assert.equal(r.status, 'UNSAFE_PROPOSAL'); assert.deepEqual(r.changedPaths, []);
  }
});
test('CODER NEGATIVE: with no tests, AXON never says it works', async () => {
  const c = { id: 'x', kind: 'on-device', needsPermission: false, async propose() { return { files: { 'a.mjs': 'export const a = 1;' }, note: 'n' }; } };
  const r = await runCoderLoop({ ...base, coder: c, runner: noTests }); assert.equal(r.status, 'NO_TESTS'); assert.equal(r.works, false);
});
test('CODER the loop feeds failures back, then passes on a fixed second attempt; budget stops a coder that never fixes it', async () => {
  const seen = [];
  const fixes = { id: 'fixer', kind: 'on-device', needsPermission: false, async propose(req) {
    seen.push(req.failures.length);
    const value = req.step === 1 ? 1 : 2;
    return { files: { 'v.mjs': `export const v = ${value};`, 'v.test.mjs': "import test from 'node:test'; import assert from 'node:assert/strict'; import { v } from './v.mjs'; test('v is 2', () => assert.equal(v, 2));" }, note: 'step ' + req.step };
  } };
  const ok = await runCoderLoop({ ...base, coder: fixes }); assert.equal(ok.status, 'TESTS_PASSED'); assert.equal(ok.steps.length, 2); assert.deepEqual(seen, [0, 1]);
  const never = { ...fixes, async propose(req) { return { files: { 'v.mjs': 'export const v = 1;', 'v.test.mjs': "import test from 'node:test'; import assert from 'node:assert/strict'; import { v } from './v.mjs'; test('v is 2', () => assert.equal(v, 2));" }, note: 'again' }; } };
  const bad = await runCoderLoop({ ...base, coder: never, stepBudget: 3 }); assert.equal(bad.status, 'TESTS_FAILED'); assert.equal(bad.steps.length, 3); assert.equal(bad.works, false);
  const cap = await runCoderLoop({ ...base, coder: never, stepBudget: 99 }); assert.equal(cap.steps.length, 8, 'budget is capped at 8');
});
test('CODER templates refuse bad parameters and a template that cannot satisfy the examples declines', async () => {
  for (const template of [{ id: 'csv-reader', params: { delimiter: '"' } }, { id: 'csv-reader', params: { delimiter: 'ab' } }, { id: 'date-format', params: { pattern: '`${x}`' } }, { id: 'regex-from-examples', params: { matches: ['a'], nonMatches: ['a'] } }, { id: 'nope', params: {} }]) {
    const r = await runCoderLoop({ ...base, coder: templateCoder, template }); assert.equal(r.status, 'CODER_DECLINED', JSON.stringify(template));
  }
});
test('CODER MUTANT: a loop that trusts "ran" without checking failures would say works on failing tests', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../dist/coder/coderLoop.js', import.meta.url), 'utf8');
  const mutant = src.replace('result.failed === 0 && result.passed === result.ran', 'result.ran > 0');
  assert.notEqual(mutant, src);
  const mod = await import('data:text/javascript;base64,' + Buffer.from(mutant).toString('base64'));
  const failing = { async run() { return { ran: 2, passed: 1, failed: 1, output: 'x' }; } };
  const c = { id: 'x', kind: 'on-device', needsPermission: false, async propose() { return { files: { 'a.mjs': 'x' }, note: '' }; } };
  const r = await mod.runCoderLoop({ ...base, coder: c, runner: failing, stepBudget: 1 });
  assert.equal(r.works, true, 'the mutant lies; the real loop (tested above) does not');
  const real = await runCoderLoop({ ...base, coder: c, runner: failing, stepBudget: 1 }); assert.equal(real.works, false);
});

test('TIER unknown or missing memory is the weakest tier; the floor rule holds', () => {
  for (const p of [null, undefined, {}, { ramMb: 0 }, { ramMb: NaN }]) assert.equal(classifyTier(p).tier, 'weak');
  assert.equal(budgetFor({}).pythonPack, 'off');
});
test('TIER classification and budgets are monotonic (stronger never gets less)', () => {
  const w = budgetFor({ ramMb: 2000 }); const m = budgetFor({ ramMb: 4000 }); const s = budgetFor({ ramMb: 8000 });
  assert.deepEqual([w.tier, m.tier, s.tier], ['weak', 'mid', 'strong']);
  for (const k of ['maxSourceBytes', 'outputCapBytes', 'timeoutMs', 'concurrentRuns', 'openEditors']) { assert.ok(w[k] <= m[k] && m[k] <= s[k], k); }
  assert.equal(budgetFor({ ramMb: 8000, lowRamFlag: true }).tier, 'weak'); assert.equal(budgetFor({ ramMb: 8000, freeStorageMb: 100 }).tier, 'weak');
});
test('TIER every number is labelled ESTIMATE and not measured; the budget is frozen; stepDown only goes down', () => {
  const s = budgetFor({ ramMb: 8000 }); assert.equal(s.label, 'ESTIMATE'); assert.equal(s.measured, false); assert.throws(() => { 'use strict'; s.tier = 'weak'; }, TypeError);
  assert.equal(stepDown(s).tier, 'mid'); assert.equal(stepDown(stepDown(stepDown(s))).tier, 'weak');
  assert.match(describeBudget(budgetFor({ ramMb: 2000 })), /estimates until measured/);
});

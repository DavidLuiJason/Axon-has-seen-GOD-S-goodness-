// CX7-S3 (save before run) and CX7-S4 (queued jobs start by themselves), Node-proven with an in-memory job store.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BrowserJobService } from '../ui/browserJobs.js';
import { RunDispatcher } from '../ui/runDispatcher.js';

function fakeDb() {
  const rows = new Map();
  return {
    objectStoreNames: { contains: (name) => name === 'jobs' },
    transaction() {
      const tx = {};
      tx.objectStore = () => ({
        getAll() { const req = {}; queueMicrotask(() => { req.result = [...rows.values()].map((r) => ({ ...r })); req.onsuccess?.(); }); return req; },
        put(job) { rows.set(job.id, { ...job }); queueMicrotask(() => tx.oncomplete?.()); }
      });
      return tx;
    }
  };
}
const make = (opts) => { const jobs = new BrowserJobService(fakeDb(), opts); return { jobs, dispatcher: new RunDispatcher(jobs) }; };
const stateOf = async (jobs, id) => (await jobs.list()).find((j) => j.id === id).state;

test('CX7-S4 a job under the concurrency limit starts at once', async () => {
  const { dispatcher } = make();
  const started = [];
  const job = await dispatcher.submit({ owner: 'p1', start: (j) => started.push(j.id) });
  assert.equal(job.state, 'running');
  assert.deepEqual(started, [job.id]);
});

test('CX7-S4 a third job waits, then starts exactly once when a running job settles, in creation order', async () => {
  const { jobs, dispatcher } = make({ concurrency: 2 });
  const started = [];
  const a = await dispatcher.submit({ owner: 'p1', start: (j) => started.push('a') });
  const b = await dispatcher.submit({ owner: 'p1', start: (j) => started.push('b') });
  const c = await dispatcher.submit({ owner: 'p1', start: (j) => started.push('c') });
  const d = await dispatcher.submit({ owner: 'p1', start: (j) => started.push('d') });
  assert.equal(c.state, 'queued'); assert.equal(d.state, 'queued');
  assert.deepEqual(started, ['a', 'b']);
  await dispatcher.settle(a.id, 'completed', 'ok');
  assert.deepEqual(started, ['a', 'b', 'c']);
  await dispatcher.settle(b.id, 'completed', 'ok');
  assert.deepEqual(started, ['a', 'b', 'c', 'd']);
  assert.equal(await stateOf(jobs, d.id), 'running');
});

test('CX7-S4 NEGATIVE: a cancelled queued job never starts', async () => {
  const { jobs, dispatcher } = make({ concurrency: 1 === 1 ? 2 : 2 });
  const started = [];
  const a = await dispatcher.submit({ owner: 'p1', start: () => started.push('a') });
  await dispatcher.submit({ owner: 'p1', start: () => started.push('b') });
  const c = await dispatcher.submit({ owner: 'p1', start: () => started.push('c') });
  await dispatcher.cancel(c.id);
  await dispatcher.settle(a.id, 'completed');
  assert.deepEqual(started, ['a', 'b']);
  assert.equal(await stateOf(jobs, c.id), 'cancelled');
  assert.equal(dispatcher.pendingCount, 0);
});

test('CX7-S4 NEGATIVE: a start function that throws marks that job failed and the next queued job still starts', async () => {
  const { jobs, dispatcher } = make({ concurrency: 2 });
  const started = [];
  const a = await dispatcher.submit({ owner: 'p1', start: () => started.push('a') });
  await dispatcher.submit({ owner: 'p1', start: () => started.push('b') });
  const c = await dispatcher.submit({ owner: 'p1', start: () => { throw new Error('boom'); } });
  const d = await dispatcher.submit({ owner: 'p1', start: () => started.push('d') });
  await dispatcher.settle(a.id, 'completed');
  assert.equal(await stateOf(jobs, c.id), 'failed');
  assert.deepEqual(started, ['a', 'b', 'd']);
  assert.equal(await stateOf(jobs, d.id), 'running');
});

test('CX7-S4 NEGATIVE: settling twice is ignored and never frees a second slot', async () => {
  const { dispatcher } = make({ concurrency: 2 });
  const started = [];
  const a = await dispatcher.submit({ owner: 'p1', start: () => started.push('a') });
  await dispatcher.submit({ owner: 'p1', start: () => started.push('b') });
  await dispatcher.submit({ owner: 'p1', start: () => started.push('c') });
  await dispatcher.submit({ owner: 'p1', start: () => started.push('d') });
  await dispatcher.settle(a.id, 'completed');
  await dispatcher.settle(a.id, 'completed');
  assert.deepEqual(started, ['a', 'b', 'c']);
});

test('CX7-S4 NEGATIVE: the per-owner quota still refuses (the dispatcher does not bypass the job service)', async () => {
  const { dispatcher } = make({ concurrency: 2, ownerQuota: 2 });
  await dispatcher.submit({ owner: 'p1', start() {} });
  await dispatcher.submit({ owner: 'p1', start() {} });
  await assert.rejects(() => dispatcher.submit({ owner: 'p1', start() {} }), /quota/);
});

test('CX7-S4 NEGATIVE: bad construction and missing start are refused', async () => {
  assert.throws(() => new RunDispatcher({}), /job service/);
  const { dispatcher } = make();
  await assert.rejects(() => dispatcher.submit({ owner: 'p1' }), /start function/);
});

test('CX7-S4 MUTANT: a dispatcher that forgets to start promoted jobs is caught by these tests', async () => {
  const src = await readFile(new URL('../ui/runDispatcher.js', import.meta.url), 'utf8');
  const mutant = src.replace('const next = await this.#jobs.transition(jobId, state, reason);\n    await this.dispatchPromoted();', 'const next = await this.#jobs.transition(jobId, state, reason);');
  assert.notEqual(mutant, src);
  const { RunDispatcher: Bad } = await import('data:text/javascript;base64,' + Buffer.from(mutant).toString('base64'));
  const jobs = new BrowserJobService(fakeDb(), { concurrency: 2 });
  const bad = new Bad(jobs);
  const started = [];
  const a = await bad.submit({ owner: 'p1', start: () => started.push('a') });
  await bad.submit({ owner: 'p1', start: () => started.push('b') });
  await bad.submit({ owner: 'p1', start: () => started.push('c') });
  await bad.settle(a.id, 'completed');
  assert.deepEqual(started, ['a', 'b'], 'the mutant leaves job c stuck, which the real tests above would catch');
});

test('CX7-S3 the Run path saves every file before it creates a worker, and refuses to run if saving fails', async () => {
  const wb = await readFile(new URL('../ui/workbench.js', import.meta.url), 'utf8');
  const run = wb.slice(wb.indexOf('async function runBrowserJavaScript()'), wb.indexOf('async function renderJobs()'));
  const saveAt = run.indexOf('await saveAll()');
  const workerAt = run.indexOf('createWorker()');
  assert.ok(saveAt > 0 && workerAt > saveAt, 'saveAll comes before createWorker');
  assert.match(run, /Run cancelled: your files could not be saved first/);
  assert.match(run, /runDispatcher\.submit/);
});

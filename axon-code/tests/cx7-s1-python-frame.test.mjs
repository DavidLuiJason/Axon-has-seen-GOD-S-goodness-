import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PythonFrameParent, buildPythonFrameHtml, PYTHON_FRAME_CSP, PYTHON_FRAME_SANDBOX } from '../dist/runtime/pythonFrame.js';

const NONCE = 'abcdEFGH12345678';
const sha = async (b) => createHash('sha256').update(b).digest('hex');
const files = { 'pyodide.mjs': 'a', 'pyodide.asm.mjs': 'bb', 'pyodide.asm.wasm': 'ccc', 'python_stdlib.zip': 'dddd', 'pyodide-lock.json': '{}' };
const bytes = (s) => new TextEncoder().encode(s);
const manifest = Object.entries(files).map(([name, s]) => ({ name, bytes: s.length, sha256: createHash('sha256').update(s).digest('hex') }));
const assets = () => new Map(Object.entries(files).map(([k, v]) => [k, bytes(v)]));
function rig(Parent = PythonFrameParent) {
  const sent = []; let handler = () => {}; let terminated = 0;
  const transport = { post: (m, t) => sent.push({ m, t }), onMessage: (h) => { handler = h; }, terminate: () => { terminated += 1; } };
  const parent = new Parent({ transport, sha256: sha, manifest, nonce: NONCE });
  return { parent, sent, emit: (m) => handler(m), get terminated() { return terminated; } };
}
const frameMsg = (m, nonce = NONCE) => ({ __axonPy: true, nonce, ...m });
async function loaded(r) { const p = r.parent.load(assets()); await new Promise((x) => setTimeout(x, 5)); r.emit(frameMsg({ type: 'ready' })); await p; }

test('S1 the frame policy allows only blob: connections and the sandbox has no same-origin', () => {
  assert.equal(PYTHON_FRAME_SANDBOX, 'allow-scripts');
  const directives = Object.fromEntries(PYTHON_FRAME_CSP.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  assert.deepEqual(directives['connect-src'], ['blob:']); assert.deepEqual(directives['default-src'], ["'none'"]);
  assert.ok(directives['script-src'].includes("'wasm-unsafe-eval'")); assert.ok(!/https?:|\*|'self'/.test(PYTHON_FRAME_CSP));
  const html = buildPythonFrameHtml(NONCE); assert.ok(html.includes(PYTHON_FRAME_CSP)); assert.ok(html.includes(NONCE));
});
test('S1 NEGATIVE: the frame source never opens a real network path (its fetch shim rejects anything not handed in)', () => {
  const html = buildPythonFrameHtml(NONCE);
  assert.match(html, /Network is not available/); assert.ok(!/XMLHttpRequest|WebSocket|importScripts|indexedDB|localStorage/.test(html));
  assert.match(html, /event\.source!==parent/); assert.match(html, /d\.nonce!==NONCE/);
});
test('S1 NEGATIVE: bad nonces are refused when building the frame', () => { for (const n of ['', 'short', 'has space 12345678', 'x'.repeat(65), '"><script>']) assert.throws(() => buildPythonFrameHtml(n), /nonce/); });
test('S1 verified assets are transferred (not copied) and load completes on the ready message', async () => {
  const r = rig(); await loaded(r);
  assert.equal(r.parent.ready, true); const msg = r.sent[0]; assert.equal(msg.m.command, 'assets'); assert.equal(msg.t.length, 5);
  assert.deepEqual(msg.m.assets.map((a) => a.name), manifest.map((e) => e.name));
});
test('S1 NEGATIVE: a tampered, resized, missing, extra or unlisted runtime file is refused before anything is sent', async () => {
  const cases = [
    (m) => m.set('pyodide.asm.wasm', bytes('xxx')), (m) => m.set('pyodide.asm.wasm', bytes('cc')), (m) => m.delete('python_stdlib.zip'), (m) => m.set('evil.js', bytes('x'))
  ];
  for (const mutate of cases) { const r = rig(); const a = assets(); mutate(a); await assert.rejects(() => r.parent.load(a)); assert.equal(r.sent.length, 0); assert.equal(r.parent.ready, false); }
  const incomplete = new PythonFrameParent({ transport: { post() {}, onMessage() {}, terminate() {} }, sha256: sha, manifest: manifest.slice(1), nonce: NONCE });
  await assert.rejects(() => incomplete.load(assets()), /missing required/);
});
test('S1 NEGATIVE: messages with a wrong or missing nonce are ignored and counted', async () => {
  const r = rig(); await loaded(r);
  const run = r.parent.run('print(1)'); r.emit(frameMsg({ type: 'completed', stdout: 'forged' }, 'WRONGnonce1234567')); r.emit({ type: 'completed', stdout: 'forged2' }); r.emit(null); r.emit('x');
  assert.equal(r.parent.ignoredMessages, 4); r.emit(frameMsg({ type: 'completed', stdout: '1\n', stderr: '' }));
  const res = await run; assert.equal(res.stdout, '1\n'); assert.equal(res.status, 'completed');
});
test('S1 run results: failure carries the message; stdout is capped by the parent too', async () => {
  const r = rig(); await loaded(r);
  let p = r.parent.run('1/0'); r.emit(frameMsg({ type: 'failed', text: 'ZeroDivisionError', stdout: '', stderr: '' })); let res = await p; assert.equal(res.status, 'failed'); assert.match(res.message, /ZeroDivision/);
  p = r.parent.run('x', { outputCapBytes: 1024 }); r.emit(frameMsg({ type: 'completed', stdout: 'y'.repeat(5000), stderr: '' })); res = await p; assert.equal(res.stdout.length, 1024);
});
test('S1 NEGATIVE: one run at a time, and run before load is refused', async () => {
  const r = rig(); await assert.rejects(() => r.parent.run('1'), /not loaded/);
  await loaded(r); const first = r.parent.run('1'); await assert.rejects(() => r.parent.run('2'), /already in progress/); r.emit(frameMsg({ type: 'completed', stdout: '', stderr: '' })); await first;
  await assert.rejects(() => r.parent.run('x'.repeat(1024 * 1024 + 1)), /1 MiB/);
});
test('S1 timeout removes the frame and demands a reload; output-limit does the same; stop() terminates', async () => {
  let r = rig(); await loaded(r); const res = await r.parent.run('while True: pass', { timeoutMs: 500 });
  assert.equal(res.status, 'timeout'); assert.equal(r.terminated, 1); assert.equal(r.parent.ready, false); await assert.rejects(() => r.parent.run('1'), /not loaded/);
  r = rig(); await loaded(r); const p = r.parent.run('print'); r.emit(frameMsg({ type: 'output-limit' })); assert.equal((await p).status, 'output-limit'); assert.equal(r.terminated, 1);
  r = rig(); await loaded(r); r.parent.stop(); assert.equal(r.terminated, 1); assert.equal(r.parent.ready, false);
});
test('S1 load times out and terminates when the frame never answers', async () => {
  const r = rig(); await assert.rejects(() => r.parent.load(assets(), 50), /in time/); assert.equal(r.terminated, 1);
});
test('S1 MUTANT: a parent that skips the checksum would send tampered bytes', async () => {
  const src = await readFile(new URL('../dist/runtime/pythonFrame.js', import.meta.url), 'utf8');
  const mutant = src.replace('if ((await this.#sha256(bytes)) !== entry.sha256)', 'if (false)');
  assert.notEqual(mutant, src);
  const mod = await import('data:text/javascript;base64,' + Buffer.from(mutant).toString('base64'));
  const r = rig(mod.PythonFrameParent); const a = assets(); a.set('pyodide.asm.wasm', bytes('xxx'));
  const p = r.parent.load(a, 50).catch(() => {}); await p; assert.equal(r.sent.length, 1, 'mutant sent tampered bytes; the real parent (tested above) sends none');
});

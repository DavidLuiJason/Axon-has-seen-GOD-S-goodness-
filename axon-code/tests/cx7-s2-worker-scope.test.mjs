// CX7-S2: the JavaScript worker's setup names must not be visible to user code,
// and the worker's own postMessage must not be reachable through the prototype chain.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const provider = await readFile(new URL('../src/runtime/browserOpaqueWorkerProvider.ts', import.meta.url), 'utf8');
const start = provider.indexOf('const SANDBOX_FRAME_HTML = `');
assert.ok(start > 0, 'frame html constant found');
const end = provider.indexOf('</script>`;', start);
const html = vm.runInNewContext(provider.slice(start + 'const SANDBOX_FRAME_HTML = '.length, end + '</script>`'.length));
const arrStart = html.indexOf('const workerSource = [');
const arrEnd = html.indexOf(".join('\\n');", arrStart);
assert.ok(arrStart > 0 && arrEnd > arrStart, 'worker source array found');
const workerSource = vm.runInNewContext(html.slice(arrStart + 'const workerSource = '.length, arrEnd + ".join('\\n')".length));

function runWorker(userSource) {
  const posted = [];
  class FakeScope {}
  FakeScope.prototype.postMessage = function (m) { posted.push({ via: 'prototype', m }); };
  FakeScope.prototype.close = function () { posted.push({ via: 'close' }); };
  FakeScope.prototype.fetch = function () { posted.push({ via: 'fetch' }); };
  const self = new FakeScope();
  self.postMessage = function (m) { posted.push({ via: 'own', m }); };
  const context = vm.createContext({ self, TextEncoder, setTimeout, Promise, Object, Number, String, JSON, Array });
  vm.runInContext(workerSource, context);
  const done = (async () => {
    await self.onmessage({ data: { type: 'axon-execute', source: userSource, sourceUrl: 'user.js', outputLimitBytes: 4096, stdin: [] } });
  })();
  return { posted, done };
}
const nativeMessages = (posted) => posted.filter((p) => p.via === 'own').map((p) => p.m);

test('CX7-S2 baseline: a normal program prints and completes', async () => {
  const { posted, done } = runWorker("console.log('hi');");
  await done;
  const msgs = nativeMessages(posted);
  assert.ok(msgs.some((m) => m.type === 'stdout' && m.text.includes('hi')));
  assert.ok(msgs.some((m) => m.type === 'completed' && m.exitCode === 0));
});

test('CX7-S2 NEGATIVE: user code cannot see the setup name nativePost', async () => {
  const { posted, done } = runWorker("console.log(typeof nativePost); try { nativePost({ type: 'completed', exitCode: 0 }); } catch (e) { console.log('blocked:' + e.name); }");
  await done;
  const out = nativeMessages(posted).filter((m) => m.type === 'stdout').map((m) => m.text).join('');
  assert.match(out, /undefined/);
  assert.match(out, /blocked:ReferenceError/);
  assert.equal(nativeMessages(posted).filter((m) => m.type === 'completed').length, 1, 'only the real completion is sent');
});

test('CX7-S2 NEGATIVE: user code cannot reach the worker postMessage through the prototype chain', async () => {
  const src = "let p = Object.getPrototypeOf(self); const reach = []; while (p && p !== Object.prototype) { reach.push(typeof p.postMessage); p = Object.getPrototypeOf(p); } console.log(JSON.stringify(reach)); try { Object.getPrototypeOf(self).postMessage.call(self, { type: 'completed', exitCode: 0, forged: true }); } catch (e) { console.log('blocked'); }";
  const { posted, done } = runWorker(src);
  await done;
  assert.equal(posted.filter((p) => p.via === 'prototype').length, 0, 'prototype postMessage never ran');
  assert.ok(!nativeMessages(posted).some((m) => m.forged));
  const out = nativeMessages(posted).filter((m) => m.type === 'stdout').map((m) => m.text).join('');
  assert.match(out, /blocked/);
});

test('CX7-S2 NEGATIVE: prototype fetch is also removed', async () => {
  const { posted, done } = runWorker("console.log(typeof Object.getPrototypeOf(self).fetch);");
  await done;
  assert.match(nativeMessages(posted).filter((m) => m.type === 'stdout').map((m) => m.text).join(''), /undefined/);
});

test('CX7-S2 MUTANT: without the function scope the forged name WOULD be visible (the test can fail)', async () => {
  const mutant = workerSource.replace(/^\(\(\) => \{\n?/, '').replace(/\}\)\(\);\s*$/, '');
  assert.notEqual(mutant, workerSource);
  const posted = [];
  const self = { postMessage(m) { posted.push(m); } };
  const context = vm.createContext({ self, TextEncoder, setTimeout, Promise, Object, Number, String, JSON, Array });
  vm.runInContext(mutant, context);
  await self.onmessage({ data: { type: 'axon-execute', source: "console.log(typeof nativePost);", sourceUrl: 'u.js', outputLimitBytes: 4096, stdin: [] } });
  assert.ok(posted.some((m) => m.type === 'stdout' && m.text.includes('function')), 'mutant leaks nativePost');
});

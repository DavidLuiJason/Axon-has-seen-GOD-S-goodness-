import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { auditScope, validateScope } from '../dist/security/securityLane.js';
const scope = { name: 'demo', allowPaths: ['app'] };
const ids = (r) => r.findings.map((f) => f.id);

test('SEC the scope file is validated: empty, absolute, parent and wildcard-only paths are refused and nothing is read', () => {
  for (const s of [{ name: 'x', allowPaths: [] }, { name: '', allowPaths: ['a'] }, { name: 'x', allowPaths: ['/etc'] }, { name: 'x', allowPaths: ['../o'] }, { name: 'x', allowPaths: ['*'] }, { name: 'x', allowPaths: ['a\\b'] }, { name: 'x', allowPaths: ['a'], denyPaths: ['..'] }]) assert.ok(validateScope(s).length, JSON.stringify(s));
  const r = auditScope({ name: 'x', allowPaths: [] }, { 'app/a.js': 'eval(x)' }); assert.equal(r.filesRead, 0); assert.deepEqual(r.findings, []);
});
test('SEC files outside the declared scope are skipped and never read; denied paths too', () => {
  const r = auditScope({ name: 'x', allowPaths: ['app'], denyPaths: ['app/vendor'] }, { 'app/a.js': 'ok();', 'other/b.js': 'eval(x)', 'app/vendor/c.js': 'eval(x)', '../d.js': 'eval(x)', 'application/e.js': 'eval(x)' });
  assert.equal(r.filesRead, 1); assert.deepEqual(r.findings, []);
  assert.deepEqual(r.skipped.map((s) => s.path).sort(), ['../d.js', 'app/vendor/c.js', 'application/e.js', 'other/b.js']);
});
test('SEC secrets are found with a line number and are NEVER printed', () => {
  const key = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
  const r = auditScope(scope, { 'app/a.js': `const x = 1;\nconst t = "${key}";\nconst password = "hunter2hunter2";\n`, 'app/k.pem': '-----BEGIN RSA PRIVATE KEY-----\nabc\n' });
  assert.ok(ids(r).includes('SEC-SECRET-TOKEN')); assert.ok(ids(r).includes('SEC-SECRET-ASSIGNMENT')); assert.ok(ids(r).includes('SEC-SECRET-PRIVATE-KEY'));
  const tok = r.findings.find((f) => f.id === 'SEC-SECRET-TOKEN'); assert.equal(tok.line, 2);
  const dump = JSON.stringify(r); assert.ok(!dump.includes(key) && !dump.includes('hunter2hunter2'), 'no secret value appears in the report');
});
test('SEC NEGATIVE: placeholders and environment lookups are not reported as secrets', () => {
  const r = auditScope(scope, { 'app/a.js': 'const password = process.env.PASSWORD;\nconst api_key = "your-api-key-here";\nconst token = "changeme-changeme";\n' });
  assert.deepEqual(ids(r).filter((i) => i.startsWith('SEC-SECRET')), []);
});
test('SEC code and script injection patterns are found; safe look-alikes are not', () => {
  const r = auditScope(scope, { 'app/a.js': 'el.innerHTML = x;\nconst f = new Function("a", body);\nwindow.postMessage(m, "*");\nevaluate(x);\nobj.eval(y);\neval(z);\nif (a === b) {}\n' });
  assert.deepEqual([...new Set(ids(r))].sort(), ['SEC-EVAL', 'SEC-INNERHTML', 'SEC-NEW-FUNCTION', 'SEC-POSTMESSAGE-STAR']);
  assert.equal(r.findings.filter((f) => f.id === 'SEC-EVAL').length, 1, 'only the bare eval( call');
});
test('SEC Android manifest: exported without permission, implicit export, debuggable, cleartext, backup; launcher and permission-guarded are fine', () => {
  const xml = `<manifest>\n<application android:debuggable="true" android:usesCleartextTraffic="true" android:allowBackup="true">\n<activity android:name=".Main" android:exported="true"><intent-filter><category android:name="android.intent.category.LAUNCHER"/></intent-filter></activity>\n<service android:name=".Open" android:exported="true"/>\n<service android:name=".Guard" android:exported="true" android:permission="p.GUARD"/>\n<receiver android:name=".Implicit"><intent-filter><action android:name="x"/></intent-filter></receiver>\n<service android:name=".Private" android:exported="false"/>\n</application></manifest>`;
  const r = auditScope(scope, { 'app/AndroidManifest.xml': xml });
  const got = ids(r).sort(); assert.deepEqual(got, ['SEC-ANDROID-BACKUP', 'SEC-ANDROID-CLEARTEXT', 'SEC-ANDROID-DEBUGGABLE', 'SEC-ANDROID-EXPORTED', 'SEC-ANDROID-EXPORTED-IMPLICIT']);
  assert.match(r.findings.find((f) => f.id === 'SEC-ANDROID-EXPORTED').evidence, /Open/);
});
test('SEC package.json: install scripts, unpinned and URL dependencies, missing lockfile', () => {
  const pkg = JSON.stringify({ scripts: { postinstall: 'node x.js' }, dependencies: { a: '*', b: 'latest', c: 'github:u/r', d: '1.2.3', e: '^2.0.0' } }, null, 2);
  const r = auditScope(scope, { 'app/package.json': pkg });
  assert.ok(ids(r).includes('SEC-INSTALL-SCRIPT') && ids(r).includes('SEC-NO-LOCKFILE')); assert.equal(r.findings.filter((f) => f.id === 'SEC-DEP-UNPINNED').length, 3);
  const withLock = auditScope(scope, { 'app/package.json': pkg, 'app/package-lock.json': '{}' }); assert.ok(!ids(withLock).includes('SEC-NO-LOCKFILE'));
  assert.ok(auditScope(scope, { 'app/package.json': '{bad' }).findings.some((f) => f.id === 'SEC-PACKAGE-UNREADABLE'));
});
test('SEC the report always states its limits and sorts high severity first', () => {
  const r = auditScope(scope, { 'app/a.js': 'el.innerHTML = 1;\neval(x);' });
  assert.ok(r.limits.some((l) => /not mean safe/.test(l))); assert.equal(r.findings[0].severity, 'high');
});
test('SEC MUTANT: a lane that ignores the scope check would read outside files', async () => {
  const src = await readFile(new URL('../dist/security/securityLane.js', import.meta.url), 'utf8');
  const mutant = src.replace("if (!scope.allowPaths.some((a) => within(path, a)))", "if (false)");
  assert.notEqual(mutant, src);
  const mod = await import('data:text/javascript;base64,' + Buffer.from(mutant.replace("from './secretRedactor.js'", "from '" + new URL('../dist/security/secretRedactor.js', import.meta.url).href + "'")).toString('base64'));
  assert.equal(mod.auditScope(scope, { 'other/b.js': 'eval(x)' }).filesRead, 1, 'mutant reads an out-of-scope file');
  assert.equal(auditScope(scope, { 'other/b.js': 'eval(x)' }).filesRead, 0);
});

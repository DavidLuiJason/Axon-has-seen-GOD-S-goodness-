import test from 'node:test';
import assert from 'node:assert/strict';
import { diffLines, compareFiles } from '../ui/changes.js';

const show = (lines) => lines.map((l) => l.type + l.text);
test('line comparison marks exactly the changed lines', () => {
  assert.deepEqual(show(diffLines('a\nb\nc', 'a\nB\nc')), [' a', '-b', '+B', ' c']);
  assert.deepEqual(show(diffLines('', 'x')), ['+x']);
  assert.deepEqual(show(diffLines('same', 'same')), [' same']);
});
test('rebuilding both sides from the comparison gives the originals', () => {
  const a = 'one\ntwo\nthree\nfour\nfive'; const b = 'zero\none\nthree\nFOUR\nfive\nsix';
  const lines = diffLines(a, b);
  assert.equal(lines.filter((l) => l.type !== '+').map((l) => l.text).join('\n'), a);
  assert.equal(lines.filter((l) => l.type !== '-').map((l) => l.text).join('\n'), b);
});
test('files added, removed and changed are listed, and equal binary files are not', () => {
  const bin = (n) => ({ path: 'p.png', content: '', bytes: new Uint8Array([n]) });
  const out = compareFiles([{ path: 'a', content: '1' }, { path: 'gone', content: 'x' }, bin(1)], [{ path: 'a', content: '2' }, { path: 'new', content: 'y' }, bin(1)]);
  assert.deepEqual(out.map((c) => `${c.path}:${c.kind}`), ['a:changed', 'gone:removed', 'new:added']);
});

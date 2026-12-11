/** AXON Games boards: draughts, reversi, hex and go rules, proven with published perft counts and hand-made positions (DT3, BOARDS1). */
import assert from 'node:assert/strict';
import { draughtsEngine } from '../src/games/boards/draughts';
import { reversiEngine } from '../src/games/boards/reversi';
import { hexEngine, hexConnected } from '../src/games/boards/hex';
import { goEngine, goScore, komiFor } from '../src/games/boards/go';
import type { BoardEngine } from '../src/games/boards/types';

function perft<S>(e: BoardEngine<S>, s: S, d: number): number {
  if (d === 0) return 1; const ms = e.moves(s); if (d === 1) return ms.length;
  let n = 0; for (const m of ms) n += perft(e, e.apply(s, m), d - 1); return n;
}
// English draughts published perft: 7, 49, 302, 1469, 7361, 36768
[7, 49, 302, 1469, 7361, 36768].forEach((v, i) => assert.equal(perft(draughtsEngine, draughtsEngine.initial(), i + 1), v, `draughts perft ${i + 1}`));
// Othello published perft: 4, 12, 56, 244, 1396, 8200
[4, 12, 56, 244, 1396, 8200].forEach((v, i) => assert.equal(perft(reversiEngine, reversiEngine.initial(), i + 1), v, `reversi perft ${i + 1}`));

// draughts: capture is compulsory, multi-jump, king crowning ends the turn
{
  const e = draughtsEngine; const s0 = e.initial(); const b = new Array<string>(64).fill('');
  const at = (sq: string): number => 'abcdefgh'.indexOf(sq[0]!) + (Number(sq[1]) - 1) * 8;
  b[at('c3')] = 'm'; b[at('d4')] = 'w'; b[at('f6')] = 'w'; b[at('h8')] = '';
  const s = { ...s0, b, turn: 0 as const, quiet: 0 };
  assert.deepEqual(e.moves(s), ['c3xe5xg7'], 'forced double jump is the only move');
  const done = e.apply(s, 'c3xe5xg7'); assert.equal(done.b[at('g7')], 'm', 'jumped man stays a man (g7 is not the far rank)');
  const b2 = new Array<string>(64).fill(''); b2[at('c7')] = 'm'; b2[at('d8')] = ''; b2[at('b6')] = 'w'; b2[at('a1')] = 'w';
  const crown = e.apply({ ...s0, b: b2, turn: 0 as const }, 'c7-d8'); assert.equal(crown.b[at('d8')], 'K', 'reaching the far row crowns');
  assert.deepEqual(e.tapPath(s, 'c3xe5xg7'), ['c3', 'e5', 'g7']);
  assert.throws(() => e.apply(s, 'c3-b4'), RangeError, 'a quiet move is illegal when a capture exists');
}
// reversi: pass when no move; game over when neither side moves
{
  const e = reversiEngine; const b = new Array<number>(64).fill(0); b[0] = 1; b[1] = 1; b[2] = 2;
  const s = { b, turn: 1 as const, passes: 0, last: [] as string[] };
  assert.deepEqual(e.moves(s), ['pass'], 'light must pass when it cannot flip');
  const full = { b: new Array<number>(64).fill(1), turn: 0 as const, passes: 0, last: [] as string[] };
  assert.deepEqual(e.result(full), { winner: 0, reason: '64 discs to 0' });
}
// hex: Hex theorem — a completely filled board has exactly one winner
{
  for (let seed = 1; seed <= 200; seed++) {
    const n = 5 + (seed % 4); let a = seed * 2654435761 >>> 0; const rnd = (): number => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const b: number[] = []; for (let i = 0; i < n * n; i++) b.push(rnd() < 0.5 ? 1 : 2);
    assert.notEqual(hexConnected(n, b, 1), hexConnected(n, b, 2), `exactly one winner on a full ${n}x${n} board (seed ${seed})`);
  }
  const e = hexEngine; let s = e.initial(3); for (const m of ['a1', 'b1', 'a2', 'b2', 'a3']) s = e.apply(s, m);
  assert.deepEqual(e.result(s), { winner: 0, reason: 'a chain from top to bottom' }, 'red column a wins');
  assert.equal(e.moves(s).length, 0);
}
// go: capture, suicide, ko, pass-pass, scoring
{
  const e = goEngine; let s = e.initial(5);
  for (const m of ['b1', 'a1', 'a2']) s = e.apply(s, m); // black b1, white a1, black a2 captures a1
  assert.equal(s.b[0], 0, 'white corner stone captured'); assert.equal(s.captured[0].length, 1);
  // suicide: white into a point with no liberties that captures nothing
  const b = new Array<number>(25).fill(0); b[1] = 1; b[5] = 1; const t = { ...e.initial(5), b, turn: 1 as const };
  assert.ok(!e.moves(t).includes('a1'), 'suicide is illegal');
  // ko: black captures at d3, white may not retake at c3 at once; after a move elsewhere it is allowed again
  const ix = (f: number, r: number): number => r * 5 + f; const kb = new Array<number>(25).fill(0);
  kb[ix(2, 2)] = 2; kb[ix(1, 2)] = 1; kb[ix(2, 1)] = 1; kb[ix(2, 3)] = 1; kb[ix(4, 2)] = 2; kb[ix(3, 1)] = 2; kb[ix(3, 3)] = 2;
  const ks = { ...e.initial(5), b: kb, turn: 0 as const };
  const afterCap = e.apply(ks, 'd3');
  assert.equal(afterCap.b[ix(2, 2)], 0, 'c3 captured'); assert.equal(afterCap.captured[0].length, 1);
  assert.ok(!e.moves(afterCap).includes('c3'), 'ko: white may not retake at once');
  const elsewhere = e.apply(e.apply(afterCap, 'a5'), 'e5');
  assert.ok(e.moves(elsewhere).includes('c3'), 'ko: legal again after a move elsewhere');
  // two passes end the game
  let p = e.initial(5); p = e.apply(p, 'pass'); p = e.apply(p, 'pass'); assert.ok(e.result(p), 'two passes end the game');
  assert.equal(e.result(p)?.winner, 1, 'empty board: komi gives white the win');
  assert.deepEqual(goScore(5, new Array<number>(25).fill(0)), { black: 0, white: komiFor(5) });
  const half = new Array<number>(25).fill(0); for (let r = 0; r < 5; r++) { half[r * 5 + 2] = 1; half[r * 5 + 3] = 2; } // black wall in column c, white wall in column d
  assert.deepEqual(goScore(5, half), { black: 5 + 10, white: 5 + 5 + komiFor(5) }, 'walls plus the space each one alone encloses, plus komi');
  assert.equal(goScore(5, half.map((v, i) => (i % 5 === 3 ? 0 : v))).black, 25, 'with no white stone, black owns every empty region');
}
console.log('PASS: draughts (perft to 36,768), reversi (perft to 8,200), hex (200 full boards, one winner each), go (capture, suicide, scoring, passes).');

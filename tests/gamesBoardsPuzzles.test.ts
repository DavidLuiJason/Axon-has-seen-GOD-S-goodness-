/** AXON Games boards: puzzles, memory and blindfold rounds. Every stored and generated answer is re-solved here by code written separately from the generators (DT3, BOARDS1). */
import assert from 'node:assert/strict';
import { applyMove, inCheck, legalMoves, parseFen } from '../src/games/boards/chess';
import type { ChessState } from '../src/games/boards/chess';
import { ENDGAME_BANK, MATE2_BANK, TACTIC_BANK } from '../src/games/boards/chessBank';
import { BOARD_LEVELS, BOARD_TIER_COUNT, checkPuzzleMove, checkRecall, startPuzzle, startRecall } from '../src/games/boards';

// A different formulation from forcedMateFirstMoves: ask "does the defender lose within n attacker moves?" after the attacker's move.
const isMate = (s: ChessState): boolean => legalMoves(s).length === 0 && inCheck(s);
function defenderLoses(s: ChessState, n: number): boolean { // defender to move; attacker must mate within n more moves
  const replies = legalMoves(s);
  if (replies.length === 0) return inCheck(s);
  if (n <= 1) return false;
  return replies.every((r) => { const t = applyMove(s, r); return legalMoves(t).some((m) => defenderLoses(applyMove(t, m), n - 1)); });
}
const solveMate = (fen: string, n: number): string[] => { const s = parseFen(fen); return legalMoves(s).filter((m) => defenderLoses(applyMove(s, m), n)); };
const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && [...a].sort().join() === [...b].sort().join();

// bank sizes
assert.ok(MATE2_BANK.every((b) => b.length >= 30), 'at least 30 mate-in-two puzzles per band');
assert.ok(ENDGAME_BANK.every((b) => b.length >= 30), 'at least 30 endgame puzzles per band');
assert.ok(TACTIC_BANK.length >= 25, 'at least 25 tactics');
const allFens = [...MATE2_BANK.flat(), ...ENDGAME_BANK.flat(), ...TACTIC_BANK].map((r) => r[0]);
assert.equal(new Set(allFens).size, allFens.length, 'no position is stored twice');

// mate in two: stored solutions equal the independent solver's, and there is no mate in one
for (const row of MATE2_BANK.flat()) {
  assert.ok(sameSet(row[1], solveMate(row[0], 2)), `mate-in-two solutions for ${row[0]}`);
  assert.equal(solveMate(row[0], 1).length, 0, `no mate in one for ${row[0]}`);
}
// endgames: band 0 = mate in one, band 1 = mate in two with no mate in one
ENDGAME_BANK[0]!.forEach((row) => assert.ok(sameSet(row[1], solveMate(row[0], 1)), `endgame mate in one ${row[0]}`));
ENDGAME_BANK[1]!.forEach((row) => { assert.ok(sameSet(row[1], solveMate(row[0], 2)), `endgame mate in two ${row[0]}`); assert.equal(solveMate(row[0], 1).length, 0); });
// tactics: re-evaluated with plain material minimax written here (own move, reply, own move)
const VAL: Record<string, number> = { p: 1, n: 3.2, b: 3.3, r: 5, q: 9, k: 0 };
const mat = (s: ChessState, me: number): number => s.b.reduce((t, p) => (p ? t + (VAL[p.toLowerCase()]! * 100) * ((p === p.toUpperCase() ? 0 : 1) === me ? 1 : -1) : t), 0);
function minimax(s: ChessState, me: number, d: number): number {
  const ms = legalMoves(s);
  if (!ms.length) return inCheck(s) ? (s.turn === me ? -9999 : 9999) : 0;
  if (d === 0) return mat(s, me);
  const vs = ms.map((m) => minimax(applyMove(s, m), me, d - 1));
  return s.turn === me ? Math.max(...vs) : Math.min(...vs);
}
for (const row of TACTIC_BANK) {
  const s = parseFen(row[0]); const vals = legalMoves(s).map((m) => ({ m, v: minimax(applyMove(s, m), 0, 2) })).sort((a, b) => b.v - a.v);
  assert.ok(sameSet(row[1], vals.filter((x) => x.v === vals[0]!.v).map((x) => x.m)), `tactic best moves for ${row[0]}`);
  assert.ok(vals[0]!.v - vals[1]!.v >= 150, 'the best move beats the next by at least 1.5 pawns');
  assert.ok(vals[0]!.v - mat(s, 0) >= 150, 'and wins at least 1.5 pawns');
}

// runtime rounds for every game, tier and level: valid, replayable, answer correct by the independent solver, answer hidden in the data a screen shows
let rounds = 0;
for (const game of ['checkmate-in-one', 'checkmate-in-two', 'chess-tactics', 'chess-endgame-challenge']) {
  for (let tier = 1; tier <= BOARD_TIER_COUNT; tier++) for (let level = 1; level <= BOARD_LEVELS; level++) for (const seed of [1, 2]) {
    const r = startPuzzle(game, tier, level, seed); rounds++;
    assert.deepEqual(r, startPuzzle(game, tier, level, seed), 'same seed, same round');
    const s = parseFen(r.fen); assert.equal(s.turn, 0, 'white to move');
    assert.ok(r.solutions.length >= 1 && r.solutions.every((m) => r.legal.includes(m)), 'solutions are legal');
    assert.ok(!r.prompt.includes(r.solutions[0]!), 'the prompt does not leak the answer');
    if (game === 'checkmate-in-one') assert.ok(sameSet(r.solutions, solveMate(r.fen, 1)), `independent mate-in-one for ${r.fen}`);
    for (const m of r.solutions) assert.ok(checkPuzzleMove(r, m).correct);
    const wrong = r.legal.find((m) => !r.solutions.includes(m))!; const w = checkPuzzleMove(r, wrong); assert.ok(!w.correct && w.legal && w.explanation.length > 10);
    assert.equal(checkPuzzleMove(r, 'a1a1').legal, false);
  }
}
// tiers get harder: mate-in-one positions hold more pieces at high tiers
const count = (fen: string): number => fen.split(' ')[0]!.replace(/[^a-zA-Z]/g, '').length;
const avg = (tier: number): number => { let t = 0; for (let seed = 1; seed <= 20; seed++) t += count(startPuzzle('checkmate-in-one', tier, 1, seed).fen); return t / 20; };
assert.ok(avg(14) > avg(1) + 3, `high tiers have more pieces (${avg(1)} vs ${avg(14)})`);

// memory and blindfold: recompute the answers independently from the data a screen is given
const sq = (name: string): number => 'abcdefgh'.indexOf(name[0]!) + (Number(name[1]) - 1) * 8;
for (let tier = 1; tier <= BOARD_TIER_COUNT; tier++) for (let level = 1; level <= BOARD_LEVELS; level++) for (const seed of [1, 2, 3]) {
  const r = startRecall('chess-position-memory', tier, level, seed); rounds++;
  assert.ok(r.view && r.memorizeMs >= 3000 && r.memorizeMs <= 12000, 'recall shows a board for 3 to 12 seconds');
  assert.ok(r.choices.includes(r.answer) && new Set(r.choices).size === r.choices.length && r.choices.length >= 2, 'choices hold the answer once');
  const cell = (name: string): string | null => r.view!.squares.find((c) => c.sq === name)!.piece;
  const names: Record<string, string> = { K: 'white king', Q: 'white queen', R: 'white rook', B: 'white bishop', N: 'white knight', P: 'white pawn', k: 'black king', q: 'black queen', r: 'black rook', b: 'black bishop', n: 'black knight', p: 'black pawn' };
  if (level === 1) { const at = /stood on ([a-h][1-8])/.exec(r.question)![1]!; assert.equal(names[cell(at)!], r.answer); }
  if (level === 2) { const who = /was the (\w+ \w+)\?/.exec(r.question)![1]!; const code = Object.keys(names).find((k) => names[k] === who)!; const found = r.view!.squares.filter((c) => c.piece === code); assert.equal(found.length, 1); assert.equal(found[0]!.sq, r.answer); }
  if (level === 3) { const n = r.view!.squares.filter((c) => c.piece && c.piece === c.piece.toUpperCase() && c.piece !== 'P' && c.piece !== 'K').length; assert.equal(String(n), r.answer); }
  assert.ok(checkRecall(r, r.answer).correct && !checkRecall(r, r.choices.find((c) => c !== r.answer)!).correct);
  assert.ok(!r.question.includes(r.answer) || level === 3, 'the question does not hold the answer');
  // blindfold: parse the moves back out of the plain-words lines and replay them
  const b = startRecall('blindfold-chess', tier, level, seed); rounds++;
  assert.equal(b.view, null, 'no board is ever given for blindfold'); assert.equal(b.memorizeMs, 0);
  const moves = [...b.moveLines.join(' ').matchAll(/([a-h][1-8]) to ([a-h][1-8])(?: \(becomes a (\w+)\))?/g)].map((m) => m[1]! + m[2]! + (m[3] ? ({ queen: 'q', rook: 'r', bishop: 'b', knight: 'n' } as Record<string, string>)[m[3]]! : ''));
  let s = parseFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'); for (const m of moves) s = applyMove(s, m);
  assert.equal(moves.length, Math.min(30, 4 + tier + level * 2), 'the move list has the planned length');
  if (/Which piece stood on/.test(b.question)) { const at = /on ([a-h][1-8])/.exec(b.question)![1]!; assert.equal(names[s.b[sq(at)]!], b.answer); }
  else if (/in check/.test(b.question)) assert.equal(inCheck(s) ? 'Yes' : 'No', b.answer);
  else { const n = s.b.filter((p) => p && p === p.toUpperCase() && p !== 'P' && p !== 'K').length; assert.equal(String(n), b.answer); }
}
assert.throws(() => startPuzzle('chess', 1, 1, 1), RangeError); assert.throws(() => startPuzzle('checkmate-in-one', 16, 1, 1), RangeError); assert.throws(() => startRecall('blindfold-chess', 1, 4, 1), RangeError);
console.log(`PASS: board puzzles: ${MATE2_BANK.flat().length} mate-in-two, ${ENDGAME_BANK.flat().length} endgame and ${TACTIC_BANK.length} tactic positions re-solved independently; ${rounds} generated rounds checked.`);

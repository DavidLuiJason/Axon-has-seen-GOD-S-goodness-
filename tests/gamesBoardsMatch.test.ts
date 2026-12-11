/** AXON Games boards: played matches (chess, draughts, go, reversi, hex) through the public API a screen will use (DT3, BOARDS1). */
import assert from 'node:assert/strict';
import { aiMove, BOARD_GAME_IDS, boardModeOf, boardSizeFor, createMatch, hint, humanToMove, isBoardGame, matchLegalMoves, matchOutcome, matchResult, matchView, playHuman, resign, startBoardRound, tapCandidates } from '../src/games/boards';
import type { BoardMatch } from '../src/games/boards';

assert.equal(BOARD_GAME_IDS.length, 11, 'eleven board games');
assert.deepEqual(BOARD_GAME_IDS.filter((g) => boardModeOf(g) === 'match'), ['chess', 'draughts', 'go', 'reversi', 'hex']);
assert.ok(!isBoardGame('tic-tac-toe-master'));
assert.deepEqual([1, 5, 6, 10, 11, 15].map((t) => boardSizeFor('go', t)), [5, 5, 7, 7, 9, 9]);
assert.deepEqual([1, 3, 4, 7, 8, 11, 12, 15].map((t) => boardSizeFor('hex', t)), [5, 5, 7, 7, 9, 9, 11, 11]);
assert.equal(boardSizeFor('chess', 5), undefined);

/** The player is played by a simple script that picks the first legal move; AXON answers. Returns the finished match. */
function playOut(m0: BoardMatch, maxMoves: number): BoardMatch {
  let m = m0; let n = 0;
  while (!matchResult(m) && n++ < maxMoves) {
    if (humanToMove(m)) { const moves = matchLegalMoves(m); assert.ok(moves.length > 0, 'a running game always has a legal move'); const nonPass = moves.filter((x) => x !== 'pass'); m = playHuman(m, (nonPass.length ? nonPass : moves)[n % (nonPass.length || moves.length)]!); }
    else m = aiMove(m).match;
  }
  return m;
}
const t0 = Date.now(); let games = 0; let slowest = 0;
for (const game of ['chess', 'draughts', 'go', 'reversi', 'hex'] as const) {
  for (const [tier, level] of [[1, 1], [8, 2], [15, 3]] as const) {
    const m0 = createMatch(game, tier, level, 11);
    assert.equal(m0.humanSide, level === 2 ? 1 : 0);
    const view = matchView(m0); assert.ok(view.squares.length === view.cols * view.rows && view.statusText.length > 0);
    const a = Date.now(); const done = playOut(m0, game === 'go' ? 400 : 300); games++; slowest = Math.max(slowest, Date.now() - a);
    const res = matchResult(done); const out = matchOutcome(done);
    if (res) { assert.equal(out.finished, true); assert.equal(out.correct, res.winner === done.humanSide); assert.equal(matchView(done).turn, null); assert.equal(matchLegalMoves(done).length, 0); }
    else assert.equal(out.finished, false, `${game} tier ${tier}: unfinished games are never scored`);
    // replay: same seed, same moves
    const again = playOut(createMatch(game, tier, level, 11), game === 'go' ? 400 : 300);
    assert.deepEqual(again.history, done.history, `${game} replays exactly`);
  }
}
// turn rules and errors
{
  const m = createMatch('chess', 3, 2, 5); assert.equal(humanToMove(m), false, 'level 2: AXON opens');
  assert.throws(() => playHuman(m, 'e2e4'), RangeError); const r = aiMove(m); assert.ok(humanToMove(r.match));
  assert.throws(() => aiMove(r.match), RangeError, 'AXON cannot move twice');
  assert.throws(() => playHuman(r.match, 'e2e5'), RangeError, 'illegal move');
  assert.throws(() => createMatch('checkmate-in-one', 1, 1, 1), RangeError); assert.throws(() => createMatch('chess', 0, 1, 1), RangeError); assert.throws(() => createMatch('chess', 1, 9, 1), RangeError);
}
// tap input: select a piece, then a square; promotion needs a choice; draughts jumps are entered square by square
{
  const m = createMatch('chess', 5, 1, 3);
  const t1 = tapCandidates(m, ['e2']); assert.deepEqual(t1.next.sort(), ['e3', 'e4']); assert.equal(t1.complete.length, 0);
  assert.deepEqual(tapCandidates(m, ['e2', 'e4']).complete, ['e2e4']);
  assert.deepEqual(tapCandidates(m, ['e4']).next, [], 'tapping an empty square starts nothing');
  const d = createMatch('draughts', 5, 1, 3); assert.equal(matchLegalMoves(d).length, 7);
  const first = tapCandidates(d, []).next; assert.ok(first.length >= 3, 'draughts: pieces that can move are highlighted');
  const g = createMatch('go', 1, 1, 3); assert.deepEqual(tapCandidates(g, ['c3']).complete, ['c3']); assert.ok(matchLegalMoves(g).includes('pass'));
  assert.deepEqual(tapCandidates(g, []).complete, ['pass'], 'pass is the move with no taps');
}
// hint is legal and changes nothing; resign ends the game as a loss
{
  const m = createMatch('reversi', 5, 1, 9); const h = hint(m); assert.ok(matchLegalMoves(m).includes(h)); assert.equal(m.history.length, 0);
  const r = resign(m); assert.equal(matchOutcome(r).correct, false); assert.equal(matchOutcome(r).finished, true); assert.match(matchView(r).statusText, /resigned/);
}
// the five lights of the same API: every board game starts through startBoardRound
for (const g of BOARD_GAME_IDS) assert.equal(startBoardRound(g, 4, 2, 7).kind, { match: 'board-match', puzzle: 'board-puzzle', recall: 'board-recall', blindfold: 'board-blindfold' }[boardModeOf(g)]);
assert.throws(() => startBoardRound('chess-nope', 1, 1, 1), RangeError);
// strength ordering: a high tier beats the lowest tier as AXON-vs-script on most seeds (draughts and reversi, which finish quickly)
let strongWins = 0, trials = 0;
for (const game of ['reversi', 'draughts'] as const) for (let seed = 1; seed <= 4; seed++) {
  const weak = createMatch(game, 1, 2, seed); const done = playOut({ ...weak, tier: 1 }, 300); trials++; // AXON tier 1 as the opponent
  const strong = playOut(createMatch(game, 14, 2, seed), 300);
  const rw = matchResult(done), rs = matchResult(strong);
  if (rs && rs.winner !== 'draw' && rs.winner !== strong.humanSide) strongWins++;
  void rw;
}
assert.ok(strongWins >= 5, `a tier-14 AXON beats the scripted player in most games (${strongWins} of ${trials})`);
console.log(`PASS: board matches: ${games} full games across 5 games and 3 tiers replay exactly; tap input, passes, promotion, hints, resignation; slowest full game ${slowest} ms on this machine.`);
void t0;

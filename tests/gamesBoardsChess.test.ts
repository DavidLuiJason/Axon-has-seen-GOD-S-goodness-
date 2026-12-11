/** AXON Games boards: the chess rules, proven against published perft counts and hand-made rule positions (DT3, BOARDS1). */
import assert from 'node:assert/strict';
import { applyMove, chessResult, inCheck, legalMoves, parseFen, perft, START_FEN, toFen } from '../src/games/boards/chess';

const P = (fen: string, depths: number[], expected: number[]): void => { depths.forEach((d, i) => assert.equal(perft(parseFen(fen), d), expected[i], `perft ${d} of ${fen}`)); };
P(START_FEN, [1, 2, 3, 4], [20, 400, 8902, 197281]);
P('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [1, 2, 3], [48, 2039, 97862]);
P('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [1, 2, 3, 4], [14, 191, 2812, 43238]);
P('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [1, 2, 3], [6, 264, 9467]);
P('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [1, 2, 3], [44, 1486, 62379]);

assert.equal(toFen(parseFen(START_FEN)), START_FEN, 'FEN round trip');
// fool's mate
let s = parseFen(START_FEN); for (const m of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) s = applyMove(s, m);
assert.deepEqual(chessResult(s), { winner: 1, reason: 'checkmate' }, 'fool\'s mate');
// stalemate
assert.deepEqual(chessResult(parseFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')), { winner: 'draw', reason: 'stalemate' });
// dead positions and fifty moves
assert.equal(chessResult(parseFen('8/8/8/4k3/8/8/4K3/8 w - - 0 1'))?.winner, 'draw');
assert.equal(chessResult(parseFen('8/8/8/4k3/8/8/4K3/7B w - - 0 1'))?.winner, 'draw');
assert.equal(chessResult(parseFen('8/8/8/4k3/8/8/4K3/7R w - - 100 80'))?.reason, 'fifty moves without a capture or pawn move');
assert.equal(chessResult(parseFen(START_FEN), 3)?.winner, 'draw', 'three repeats');
// castling rules
assert.ok(legalMoves(parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')).includes('e1g1'), 'king side castling');
assert.ok(!legalMoves(parseFen('r3k2r/8/8/8/8/5r2/8/R3K2R w KQkq - 0 1')).includes('e1g1'), 'no castling through an attacked square');
assert.ok(!legalMoves(parseFen('r3k2r/8/8/8/4r3/8/8/R3K2R w KQkq - 0 1')).includes('e1g1'), 'no castling out of check');
assert.ok(!legalMoves(parseFen('r3k2r/8/8/8/8/8/8/R3K2R w Qkq - 0 1')).includes('e1g1'), 'no castling without the right');
// en passant, only right after the double step
const ep = applyMove(parseFen('4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1'), 'e2e4');
assert.ok(legalMoves(ep).includes('d4e3'), 'en passant is offered');
assert.equal(applyMove(ep, 'd4e3').b[28], '', 'the captured pawn is removed');
assert.ok(!legalMoves(applyMove(applyMove(ep, 'e8d8'), 'e1d1')).includes('d4e3'), 'en passant expires');
// promotion gives four choices
const promo = legalMoves(parseFen('8/P6k/8/8/8/8/8/K7 w - - 0 1')).filter((m) => m.startsWith('a7a8'));
assert.deepEqual(promo.sort(), ['a7a8b', 'a7a8n', 'a7a8q', 'a7a8r']);
// a pinned piece may not move off the pin line
assert.ok(!legalMoves(parseFen('4r3/8/8/8/8/8/4N3/4K2k w - - 0 1')).some((m) => m.startsWith('e2') && !m.startsWith('e2e')), 'pinned knight has no move');
assert.ok(inCheck(parseFen('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1')));
let bad = 0; try { applyMove(parseFen(START_FEN), 'e2e5'); } catch { bad++; } assert.equal(bad, 1, 'illegal move throws');
console.log('PASS: chess rules: 5 published perft positions (up to 197,281 nodes), mate, stalemate, draws, castling, en passant, promotion, pins.');

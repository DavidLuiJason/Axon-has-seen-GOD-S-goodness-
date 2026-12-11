/** Chess puzzle positions (DT3, BOARDS1). Mate in one is generated at run time from a seeded random source; mate in two, tactics and endgames come from a stored bank
 * (chessBank.ts) that is rebuilt by buildChessBank() and RE-SOLVED by tests/gamesBoardsPuzzles.test.ts with a separate brute-force solver, so no stored answer is trusted. */
import { attacked, forcedMateFirstMoves, idxName, inCheck, kingSquare, legalMoves, matingMoves, parseFen, toFen, applyMove, material } from './chess';
import type { ChessState } from './chess';

type Rng = () => number;
const pick = <T,>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)]!;

/** A random legal position: kings not touching, the side NOT to move is not in check. White to move. Pawns stay off the first and last ranks. */
export function randomPosition(rng: Rng, white: string, black: string): ChessState | null {
  const b: string[] = new Array(64).fill('');
  const free = (): number => { for (let k = 0; k < 200; k++) { const i = Math.floor(rng() * 64); if (b[i] === '') return i; } return -1; };
  const place = (p: string): boolean => {
    for (let k = 0; k < 200; k++) {
      const i = free(); if (i < 0) return false;
      const rank = Math.floor(i / 8); if (p.toUpperCase() === 'P' && (rank === 0 || rank === 7)) continue;
      b[i] = p; return true;
    }
    return false;
  };
  if (!place('K') || !place('k')) return null;
  const wk = b.indexOf('K'), bk = b.indexOf('k');
  if (Math.abs((wk % 8) - (bk % 8)) <= 1 && Math.abs(Math.floor(wk / 8) - Math.floor(bk / 8)) <= 1) return null;
  for (const p of white) if (!place(p.toUpperCase())) return null;
  for (const p of black) if (!place(p.toLowerCase())) return null;
  const s: ChessState = { b, turn: 0, castling: '', ep: -1, half: 0, full: 1, last: [], captured: [[], []] };
  if (attacked(b, kingSquare(b, 1), 0)) return null; // black may not already be in check with white to move
  return s;
}

export interface PuzzleSpec { white: string; black: string }

/** Piece sets by tier for mate in one: more pieces and more black defenders as the tier rises. */
export function mateInOneSet(tier: number): PuzzleSpec[] {
  if (tier <= 3) return [{ white: 'Q', black: '' }, { white: 'RR', black: '' }, { white: 'QR', black: '' }];
  if (tier <= 7) return [{ white: 'QB', black: 'p' }, { white: 'RRN', black: 'p' }, { white: 'QN', black: 'pp' }];
  if (tier <= 11) return [{ white: 'QRB', black: 'ppr' }, { white: 'QNB', black: 'ppn' }, { white: 'RRBN', black: 'ppb' }];
  return [{ white: 'QRBN', black: 'pppr' }, { white: 'QRRN', black: 'ppbn' }, { white: 'QBBN', black: 'pppnb' }];
}

export interface BoardPuzzle { fen: string; solutions: string[]; kind: 'mate1' | 'mate2' | 'tactic' | 'endgame'; note: string }

export function makeMateInOne(rng: Rng, tier: number): BoardPuzzle {
  for (let attempt = 0; attempt < 6000; attempt++) {
    const spec = pick(rng, mateInOneSet(tier));
    const s = randomPosition(rng, spec.white, spec.black); if (!s || inCheck(s)) continue;
    const mates = matingMoves(s);
    if (mates.length < 1 || mates.length > 2) continue;
    if (legalMoves(s).length < 8) continue;
    return { fen: toFen(s), solutions: mates, kind: 'mate1', note: 'White to move: find the checkmate.' };
  }
  return { fen: '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', solutions: ['a1a8'], kind: 'mate1', note: 'White to move: find the checkmate.' };
}

// ---- bank building (offline) -------------------------------------------------------------------------------------------------

export const MATE2_BANDS: PuzzleSpec[][] = [
  [{ white: 'QR', black: '' }, { white: 'RR', black: '' }, { white: 'QB', black: '' }],
  [{ white: 'QN', black: 'p' }, { white: 'RRB', black: 'p' }, { white: 'QRN', black: 'pp' }],
  [{ white: 'QRB', black: 'ppb' }, { white: 'QNN', black: 'ppr' }, { white: 'RRBN', black: 'pppn' }],
];

export function makeMateInTwo(rng: Rng, band: number, maxAttempts = 4000): BoardPuzzle | null {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const spec = pick(rng, MATE2_BANDS[band]!);
    const s = randomPosition(rng, spec.white, spec.black); if (!s || inCheck(s)) continue;
    const bk = kingSquare(s.b, 1); const f = bk % 8, r = Math.floor(bk / 8);
    if (f > 0 && f < 7 && r > 0 && r < 7) continue; // quick filter: black king on an edge makes mate in two likely
    if (matingMoves(s).length) continue;
    const sol = forcedMateFirstMoves(s, 2);
    if (sol.length < 1 || sol.length > 3) continue;
    return { fen: toFen(s), solutions: sol, kind: 'mate2', note: 'White to move: checkmate in two moves, whatever Black replies.' };
  }
  return null;
}

/** Plain material minimax (own move, reply, own move) used to define a tactic. Deliberately simple so a test can re-implement it. */
export function tacticValues(s: ChessState): Array<{ move: string; value: number }> {
  const me = s.turn;
  const val = (st: ChessState, d: number): number => {
    const ms = legalMoves(st);
    if (ms.length === 0) return inCheck(st) ? (st.turn === me ? -9999 : 9999) : 0;
    if (d === 0) return material(st.b, me);
    let best = st.turn === me ? -Infinity : Infinity;
    for (const m of ms) { const v = val(applyMove(st, m), d - 1); best = st.turn === me ? Math.max(best, v) : Math.min(best, v); }
    return best;
  };
  return legalMoves(s).map((move) => ({ move, value: val(applyMove(s, move), 2) }));
}

export function makeTactic(rng: Rng, maxAttempts = 3000): BoardPuzzle | null {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let s = parseFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    const plies = 8 + Math.floor(rng() * 14);
    let ok = true;
    for (let i = 0; i < plies; i++) { const ms = legalMoves(s); if (!ms.length) { ok = false; break; } const caps = ms.filter((m) => s.b[idxToIndex(m.slice(2, 4))] !== ''); s = applyMove(s, rng() < 0.4 && caps.length ? pick(rng, caps) : pick(rng, ms)); }
    if (!ok || s.turn !== 0 || inCheck(s) || legalMoves(s).length < 12) continue;
    const vals = tacticValues(s).sort((a, b) => b.value - a.value);
    const base = material(s.b, 0);
    if (vals.length < 2) continue;
    const best = vals[0]!.value, second = vals[1]!.value;
    if (best - base < 150 || best - second < 150 || best >= 9000) continue;
    return { fen: toFen(s), solutions: vals.filter((v) => v.value === best).map((v) => v.move), kind: 'tactic', note: 'White to move: find the move that wins material by force.' };
  }
  return null;
}
const idxToIndex = (sq: string): number => 'abcdefgh'.indexOf(sq[0]!) + (Number(sq[1]) - 1) * 8;

export const ENDGAME_SETS: PuzzleSpec[][] = [
  [{ white: 'Q', black: '' }, { white: 'R', black: '' }, { white: 'RR', black: '' }],
  [{ white: 'R', black: '' }, { white: 'QB', black: '' }, { white: 'RB', black: '' }],
];
/** Endgame bank: a lone black king against heavy pieces. Band 0 = mate in one, band 1 = mate in two. */
export function makeEndgame(rng: Rng, band: number, maxAttempts = 6000): BoardPuzzle | null {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const spec = pick(rng, ENDGAME_SETS[band]!);
    const s = randomPosition(rng, spec.white, spec.black); if (!s || inCheck(s)) continue;
    const bk = kingSquare(s.b, 1); const f = bk % 8, r = Math.floor(bk / 8);
    if (band === 1 && f > 0 && f < 7 && r > 0 && r < 7) continue;
    const sol = band === 0 ? matingMoves(s) : (matingMoves(s).length ? [] : forcedMateFirstMoves(s, 2));
    if (sol.length < 1 || sol.length > 3) continue;
    if (band === 0 && legalMoves(s).length < 8) continue;
    return { fen: toFen(s), solutions: sol, kind: 'endgame', note: band === 0 ? 'Endgame, White to move: deliver checkmate.' : 'Endgame, White to move: checkmate in two moves, whatever Black replies.' };
  }
  return null;
}
export { idxName };

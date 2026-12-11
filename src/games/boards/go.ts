/** Go on 5x5, 7x7 or 9x9 (DT3, BOARDS1). Side 0 = black (moves first), side 1 = white. Captures, no suicide, simple ko (a move may not recreate the position before the opponent's last move),
 * two passes end the game, area scoring (stones plus empty regions that touch only one colour) with komi 0.5 / 4.5 / 6.5. A cap of size*size*3 plies ends a game that never finishes. */
import type { BoardEngine, GameResult, Side } from './types';
import { FILES } from './types';

export interface GoState { n: number; b: number[]; turn: Side; passes: number; prev: string; plies: number; last: string[]; captured: [string[], string[]] } // 0 empty, 1 black, 2 white
const nm = (n: number, i: number): string => `${FILES[i % n]}${Math.floor(i / n) + 1}`;
const ix = (n: number, sq: string): number => FILES.indexOf(sq[0]!) + (Number(sq.slice(1)) - 1) * n;
function nbs(n: number, i: number): number[] { const f = i % n, r = Math.floor(i / n); const o: number[] = []; if (f > 0) o.push(i - 1); if (f < n - 1) o.push(i + 1); if (r > 0) o.push(i - n); if (r < n - 1) o.push(i + n); return o; }
export const komiFor = (n: number): number => (n <= 5 ? 0.5 : n <= 7 ? 4.5 : 6.5);

export function groupOf(n: number, b: readonly number[], at: number): { stones: number[]; libs: Set<number> } {
  const color = b[at]!; const stones = [at]; const seen = new Set([at]); const libs = new Set<number>();
  for (let k = 0; k < stones.length; k++) for (const x of nbs(n, stones[k]!)) { if (b[x] === 0) libs.add(x); else if (b[x] === color && !seen.has(x)) { seen.add(x); stones.push(x); } }
  return { stones, libs };
}
/** Plays a stone if legal. Returns the new board and captures, or null for suicide or an occupied point. */
function place(n: number, b: readonly number[], at: number, me: number): { b: number[]; caps: number[] } | null {
  if (b[at] !== 0) return null;
  const nb = b.slice(); nb[at] = me; const caps: number[] = [];
  for (const x of nbs(n, at)) if (nb[x] === 3 - me) { const g = groupOf(n, nb, x); if (g.libs.size === 0) for (const st of g.stones) if (nb[st] !== 0) { nb[st] = 0; caps.push(st); } }
  if (groupOf(n, nb, at).libs.size === 0) return null;
  return { b: nb, caps };
}
export function goScore(n: number, b: readonly number[]): { black: number; white: number } {
  let black = 0, white = 0; const seen = new Set<number>();
  for (let i = 0; i < n * n; i++) {
    if (b[i] === 1) black++; else if (b[i] === 2) white++;
    else if (!seen.has(i)) {
      const region = [i]; seen.add(i); let tb = false, tw = false;
      for (let k = 0; k < region.length; k++) for (const x of nbs(n, region[k]!)) { if (b[x] === 0) { if (!seen.has(x)) { seen.add(x); region.push(x); } } else if (b[x] === 1) tb = true; else tw = true; }
      if (tb && !tw) black += region.length; else if (tw && !tb) white += region.length;
    }
  }
  return { black, white: white + komiFor(n) };
}
const resultOf = (s: GoState): GameResult | null => {
  if (s.passes < 2 && s.plies < s.n * s.n * 3) return null;
  const sc = goScore(s.n, s.b); const diff = sc.black - sc.white;
  return { winner: diff > 0 ? 0 : 1, reason: `${sc.black} points for black, ${sc.white} for white (komi included)` };
};
const keyOf = (b: readonly number[]): string => b.join('');

export const goEngine: BoardEngine<GoState> = {
  id: 'go',
  initial: (size = 9) => { if (![5, 7, 9].includes(size)) throw new RangeError('go size 5, 7 or 9'); return { n: size, b: new Array<number>(size * size).fill(0), turn: 0, passes: 0, prev: '', plies: 0, last: [], captured: [[], []] }; },
  turn: (s) => s.turn,
  moves: (s) => {
    if (resultOf(s)) return [];
    const out: string[] = [];
    for (let i = 0; i < s.n * s.n; i++) { const p = place(s.n, s.b, i, s.turn + 1); if (p && keyOf(p.b) !== s.prev) out.push(nm(s.n, i)); }
    out.push('pass'); return out;
  },
  tapPath: (_s, m) => (m === 'pass' ? [] : [m]),
  apply: (s, m) => {
    if (!goEngine.moves(s).includes(m)) throw new RangeError(`illegal move ${m}`);
    const next: Side = s.turn === 0 ? 1 : 0;
    if (m === 'pass') return { ...s, turn: next, passes: s.passes + 1, prev: keyOf(s.b), plies: s.plies + 1, last: [] };
    const p = place(s.n, s.b, ix(s.n, m), s.turn + 1)!;
    const captured: [string[], string[]] = [s.captured[0].slice(), s.captured[1].slice()]; for (const c of p.caps) captured[s.turn].push(s.turn === 0 ? 'white' : 'black');
    return { n: s.n, b: p.b, turn: next, passes: 0, prev: keyOf(s.b), plies: s.plies + 1, last: [m, ...p.caps.map((c) => nm(s.n, c))], captured };
  },
  result: resultOf,
  evaluate: (s, side) => { const sc = goScore(s.n, s.b); return (side === 0 ? 1 : -1) * (sc.black - sc.white); },
  view: (s, last) => {
    const squares = [];
    for (let r = s.n - 1; r >= 0; r--) for (let f = 0; f < s.n; f++) { const v = s.b[r * s.n + f]!; squares.push({ sq: nm(s.n, r * s.n + f), piece: v === 0 ? null : v === 1 ? 'black' : 'white', dark: false }); }
    const res = resultOf(s); const sc = goScore(s.n, s.b);
    return { cols: s.n, rows: s.n, squares, legend: { black: 'black stone', white: 'white stone' }, turn: res ? null : s.turn, lastMove: last, checkSquare: null, captured: s.captured,
      statusText: res ? `${res.winner === 0 ? 'Black' : 'White'} wins: ${res.reason}` : `${s.turn === 0 ? 'Black' : 'White'} to move (black ${sc.black}, white ${sc.white})` };
  },
  key: (s) => `${s.turn}|${keyOf(s.b)}`,
};

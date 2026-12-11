/** Hex (DT3, BOARDS1). Side 0 = Orange (code 'red') joins top and bottom, side 1 = Light (code 'blue') joins left and right. The codes stay 'red' and 'blue'; the words shown to the player are Orange and Light so the board uses only AXON's own colours. No swap rule (stated to the player). Sizes 5 to 11.
 * Cell (file f, rank r): rank 1 is the bottom row. Neighbours of (f,r): (f+1,r) (f-1,r) (f,r+1) (f,r-1) (f+1,r-1) (f-1,r+1). */
import type { BoardEngine, GameResult, Side } from './types';
import { FILES } from './types';

export interface HexState { n: number; b: number[]; turn: Side; last: string[] } // 0 empty, 1 red, 2 blue; index = rank*n+file
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
const nm = (n: number, i: number): string => `${FILES[i % n]}${Math.floor(i / n) + 1}`;
const ix = (n: number, sq: string): number => FILES.indexOf(sq[0]!) + (Number(sq.slice(1)) - 1) * n;

function neighbours(n: number, i: number): number[] {
  const f = i % n, r = Math.floor(i / n); const o: number[] = [];
  for (const [df, dr] of NB) { const ff = f + df!, rr = r + dr!; if (ff >= 0 && ff < n && rr >= 0 && rr < n) o.push(rr * n + ff); }
  return o;
}
/** True when `player` (1 red, 2 blue) has a connected chain between their two edges. */
export function hexConnected(n: number, b: readonly number[], player: number): boolean {
  const seen = new Set<number>(); const stack: number[] = [];
  for (let k = 0; k < n; k++) { const i = player === 1 ? (n - 1) * n + k : k * n; if (b[i] === player) { stack.push(i); seen.add(i); } } // red starts on the top row (rank n), blue on the left file
  while (stack.length) {
    const c = stack.pop()!;
    if (player === 1 ? Math.floor(c / n) === 0 : c % n === n - 1) return true;
    for (const x of neighbours(n, c)) if (b[x] === player && !seen.has(x)) { seen.add(x); stack.push(x); }
  }
  return false;
}
/** Cheapest number of empty cells `player` still needs to fill to connect (own stones cost 0, empty 1, opponent blocked). */
export function hexDistance(n: number, b: readonly number[], player: number): number {
  const INF = 1e9; const d = new Array<number>(n * n).fill(INF); const dq: number[] = [];
  const cost = (i: number): number => (b[i] === player ? 0 : b[i] === 0 ? 1 : INF);
  for (let k = 0; k < n; k++) { const i = player === 1 ? (n - 1) * n + k : k * n; const c = cost(i); if (c < INF) { d[i] = c; dq.push(i); } }
  // simple Dijkstra on a tiny graph
  const done = new Set<number>();
  while (dq.length) {
    dq.sort((x, y) => d[x]! - d[y]!); const c = dq.shift()!; if (done.has(c)) continue; done.add(c);
    for (const x of neighbours(n, c)) { const w = cost(x); if (w < INF && d[c]! + w < d[x]!) { d[x] = d[c]! + w; dq.push(x); } }
  }
  let best = INF;
  for (let k = 0; k < n; k++) { const i = player === 1 ? k : k * n + (n - 1); best = Math.min(best, d[i]!); }
  return best;
}
const resultOf = (s: HexState): GameResult | null => hexConnected(s.n, s.b, 1) ? { winner: 0, reason: 'a chain from top to bottom' } : hexConnected(s.n, s.b, 2) ? { winner: 1, reason: 'a chain from left to right' } : null;

export const hexEngine: BoardEngine<HexState> = {
  id: 'hex',
  initial: (size = 7) => { if (size < 3 || size > 11) throw new RangeError('hex size 3 to 11'); return { n: size, b: new Array<number>(size * size).fill(0), turn: 0, last: [] }; },
  turn: (s) => s.turn,
  moves: (s) => (resultOf(s) ? [] : s.b.map((v, i) => (v === 0 ? nm(s.n, i) : '')).filter((x) => x !== '')),
  tapPath: (_s, m) => [m],
  apply: (s, m) => {
    const i = ix(s.n, m); if (s.b[i] !== 0 || resultOf(s)) throw new RangeError(`illegal move ${m}`);
    const b = s.b.slice(); b[i] = s.turn + 1; return { n: s.n, b, turn: s.turn === 0 ? 1 : 0, last: [m] };
  },
  result: resultOf,
  evaluate: (s, side) => { const me = side + 1; return Math.min(60, hexDistance(s.n, s.b, 3 - me)) - Math.min(60, hexDistance(s.n, s.b, me)); },
  view: (s, last) => {
    const squares = [];
    for (let r = s.n - 1; r >= 0; r--) for (let f = 0; f < s.n; f++) { const v = s.b[r * s.n + f]!; squares.push({ sq: nm(s.n, r * s.n + f), piece: v === 0 ? null : v === 1 ? 'red' : 'blue', dark: false }); }
    const res = resultOf(s);
    return { cols: s.n, rows: s.n, squares, legend: { red: 'orange stone (joins top and bottom)', blue: 'light stone (joins left and right)' }, turn: res ? null : s.turn, lastMove: last, checkSquare: null, captured: [[], []], statusText: res ? `${res.winner === 0 ? 'Orange' : 'Light'} wins: ${res.reason}` : `${s.turn === 0 ? 'Orange' : 'Light'} to move` };
  },
  key: (s) => `${s.turn}|${s.b.join('')}`,
};

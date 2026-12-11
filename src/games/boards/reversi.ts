/** Reversi / Othello 8x8 (DT3, BOARDS1). Side 0 = dark (moves first), side 1 = light. A player with no move passes; two passes in a row end the game. */
import type { BoardEngine, BoardView, GameResult, Side } from './types';
import { FILES } from './types';

export interface ReversiState { b: number[]; turn: Side; passes: number; last: string[] } // b: 0 empty, 1 dark, 2 light; index = rank*8+file, rank 0 = bottom
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const nm = (i: number): string => `${FILES[i % 8]}${Math.floor(i / 8) + 1}`;
const ix = (sq: string): number => FILES.indexOf(sq[0]!) + (Number(sq.slice(1)) - 1) * 8;

function flips(b: readonly number[], at: number, me: number): number[] {
  if (b[at] !== 0) return [];
  const out: number[] = []; const f = at % 8, r = Math.floor(at / 8);
  for (const [df, dr] of DIRS) {
    const run: number[] = []; let ff = f + df!, rr = r + dr!;
    while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8 && b[rr * 8 + ff] === 3 - me) { run.push(rr * 8 + ff); ff += df!; rr += dr!; }
    if (run.length && ff >= 0 && ff < 8 && rr >= 0 && rr < 8 && b[rr * 8 + ff] === me) out.push(...run);
  }
  return out;
}
const placeMoves = (b: readonly number[], me: number): number[] => { const o: number[] = []; for (let i = 0; i < 64; i++) if (flips(b, i, me).length) o.push(i); return o; };
const count = (b: readonly number[], v: number): number => b.filter((x) => x === v).length;

const WEIGHT = [
  100, -20, 10, 5, 5, 10, -20, 100, -20, -50, -2, -2, -2, -2, -50, -20, 10, -2, 1, 1, 1, 1, -2, 10, 5, -2, 1, 0, 0, 1, -2, 5,
  5, -2, 1, 0, 0, 1, -2, 5, 10, -2, 1, 1, 1, 1, -2, 10, -20, -50, -2, -2, -2, -2, -50, -20, 100, -20, 10, 5, 5, 10, -20, 100,
];

function resultOf(s: ReversiState): GameResult | null {
  if (s.passes < 2 && (placeMoves(s.b, s.turn + 1).length > 0 || placeMoves(s.b, 2 - s.turn).length > 0)) return null;
  const d = count(s.b, 1), l = count(s.b, 2);
  if (d === l) return { winner: 'draw', reason: `${d} to ${l}` };
  return { winner: d > l ? 0 : 1, reason: `${Math.max(d, l)} discs to ${Math.min(d, l)}` };
}

export const reversiEngine: BoardEngine<ReversiState> = {
  id: 'reversi',
  initial: () => { const b = new Array<number>(64).fill(0); b[27] = 2; b[36] = 2; b[28] = 1; b[35] = 1; return { b, turn: 0, passes: 0, last: [] }; },
  turn: (s) => s.turn,
  moves: (s) => {
    if (resultOf(s)) return [];
    const m = placeMoves(s.b, s.turn + 1).map(nm);
    return m.length ? m : ['pass'];
  },
  tapPath: (_s, m) => (m === 'pass' ? [] : [m]),
  apply: (s, m) => {
    if (!reversiEngine.moves(s).includes(m)) throw new RangeError(`illegal move ${m}`);
    const next: Side = s.turn === 0 ? 1 : 0;
    if (m === 'pass') return { b: s.b, turn: next, passes: s.passes + 1, last: [] };
    const at = ix(m); const me = s.turn + 1; const fl = flips(s.b, at, me); const b = s.b.slice();
    b[at] = me; for (const f of fl) b[f] = me;
    return { b, turn: next, passes: 0, last: [m, ...fl.map(nm)] };
  },
  result: resultOf,
  evaluate: (s, side) => {
    const me = side + 1; let v = 0;
    for (let i = 0; i < 64; i++) if (s.b[i] === me) v += WEIGHT[i]!; else if (s.b[i] === 3 - me) v -= WEIGHT[i]!;
    const mob = placeMoves(s.b, me).length - placeMoves(s.b, 3 - me).length;
    const discs = count(s.b, me) - count(s.b, 3 - me);
    const empty = count(s.b, 0);
    return v + mob * 8 + (empty < 14 ? discs * 6 : 0);
  },
  view: (s, last) => {
    const squares = [];
    for (let r = 7; r >= 0; r--) for (let f = 0; f < 8; f++) { const v = s.b[r * 8 + f]!; squares.push({ sq: nm(r * 8 + f), piece: v === 0 ? null : v === 1 ? 'dark' : 'light', dark: false }); }
    const res = resultOf(s); const d = count(s.b, 1), l = count(s.b, 2);
    const statusText = res ? (res.winner === 'draw' ? `Draw, ${res.reason}` : `${res.winner === 0 ? 'Dark' : 'Light'} wins, ${res.reason}`) : `${s.turn === 0 ? 'Dark' : 'Light'} to move (dark ${d}, light ${l})`;
    return { cols: 8, rows: 8, squares, legend: { dark: 'dark disc', light: 'light disc' }, turn: res ? null : s.turn, lastMove: last, checkSquare: null, captured: [[], []], statusText };
  },
  key: (s) => `${s.turn}|${s.b.join('')}`,
};

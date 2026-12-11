/** English draughts (checkers) 8x8 (DT3, BOARDS1). Side 0 = dark men moving UP the screen (rank increases), side 1 = light men moving down. Dark squares only.
 * Captures are compulsory; a capturing piece must keep jumping; a man that reaches the far rank becomes a king and the turn ends; kings move and jump one step any diagonal.
 * Draw after 80 plies with no capture and no man move. A player with no legal move loses. */
import type { BoardEngine, GameResult, Side } from './types';
import { FILES } from './types';

export interface DraughtsState { b: string[]; turn: Side; quiet: number; last: string[]; captured: [string[], string[]] } // b entries: '' | 'm' dark man | 'K' dark king | 'w' light man | 'W' light king
const nm = (i: number): string => `${FILES[i % 8]}${Math.floor(i / 8) + 1}`;
const mine = (p: string, side: Side): boolean => (side === 0 ? p === 'm' || p === 'K' : p === 'w' || p === 'W');
const isKing = (p: string): boolean => p === 'K' || p === 'W';

interface Path { sq: number[]; caps: number[]; becameKing: boolean }
function dirsFor(p: string): number[][] { return isKing(p) ? [[1, 1], [-1, 1], [1, -1], [-1, -1]] : p === 'm' ? [[1, 1], [-1, 1]] : [[1, -1], [-1, -1]]; }

function jumpsFrom(b: string[], from: number, side: Side): Path[] {
  const out: Path[] = [];
  const walk = (cur: number, piece: string, sq: number[], caps: number[]): void => {
    let any = false;
    for (const [df, dr] of dirsFor(piece)) {
      const f = cur % 8, r = Math.floor(cur / 8); const mf = f + df!, mr = r + dr!, tf = f + 2 * df!, tr = r + 2 * dr!;
      if (tf < 0 || tf > 7 || tr < 0 || tr > 7) continue;
      const mid = mr * 8 + mf, to = tr * 8 + tf;
      if (mine(b[mid]!, side === 0 ? 1 : 0) && b[mid] !== '' && !caps.includes(mid) && (b[to] === '' || to === from)) {
        any = true;
        const crown = !isKing(piece) && ((side === 0 && tr === 7) || (side === 1 && tr === 0));
        const np = crown ? (side === 0 ? 'K' : 'W') : piece;
        if (crown) out.push({ sq: [...sq, to], caps: [...caps, mid], becameKing: true });
        else walk(to, np, [...sq, to], [...caps, mid]);
      }
    }
    if (!any && caps.length) out.push({ sq, caps, becameKing: false });
  };
  walk(from, b[from]!, [from], []);
  return out;
}

function allPaths(s: DraughtsState): Path[] {
  const jumps: Path[] = [];
  for (let i = 0; i < 64; i++) if (mine(s.b[i]!, s.turn)) jumps.push(...jumpsFrom(s.b, i, s.turn));
  if (jumps.length) return jumps;
  const steps: Path[] = [];
  for (let i = 0; i < 64; i++) {
    const p = s.b[i]!; if (!mine(p, s.turn)) continue;
    for (const [df, dr] of dirsFor(p)) {
      const f = i % 8 + df!, r = Math.floor(i / 8) + dr!; if (f < 0 || f > 7 || r < 0 || r > 7) continue;
      const to = r * 8 + f; if (s.b[to] === '') steps.push({ sq: [i, to], caps: [], becameKing: !isKing(p) && ((s.turn === 0 && r === 7) || (s.turn === 1 && r === 0)) });
    }
  }
  return steps;
}
const pathId = (p: Path): string => p.sq.map(nm).join(p.caps.length ? 'x' : '-');
const resultOf = (s: DraughtsState): GameResult | null => {
  if (allPaths(s).length === 0) return { winner: s.turn === 0 ? 1 : 0, reason: 'the other side has no move left' };
  if (s.quiet >= 80) return { winner: 'draw', reason: 'eighty plies with no capture or man move' };
  return null;
};

export const draughtsEngine: BoardEngine<DraughtsState> = {
  id: 'draughts',
  initial: () => {
    const b = new Array<string>(64).fill('');
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) if ((r + f) % 2 === 0) { if (r < 3) b[r * 8 + f] = 'm'; else if (r > 4) b[r * 8 + f] = 'w'; }
    return { b, turn: 0, quiet: 0, last: [], captured: [[], []] };
  },
  turn: (s) => s.turn,
  moves: (s) => (resultOf(s) ? [] : allPaths(s).map(pathId)),
  tapPath: (_s, m) => m.split(/[-x]/),
  apply: (s, m) => {
    const path = allPaths(s).find((p) => pathId(p) === m); if (!path || resultOf(s)) throw new RangeError(`illegal move ${m}`);
    const b = s.b.slice(); const from = path.sq[0]!, to = path.sq[path.sq.length - 1]!; const piece = b[from]!;
    const captured: [string[], string[]] = [s.captured[0].slice(), s.captured[1].slice()];
    for (const c of path.caps) { captured[s.turn].push(b[c]!); b[c] = ''; }
    b[from] = ''; b[to] = path.becameKing ? (s.turn === 0 ? 'K' : 'W') : piece;
    return { b, turn: s.turn === 0 ? 1 : 0, quiet: path.caps.length || !isKing(piece) ? 0 : s.quiet + 1, last: [...path.sq.map(nm), ...path.caps.map(nm)], captured };
  },
  result: resultOf,
  evaluate: (s, side) => {
    let v = 0;
    for (let i = 0; i < 64; i++) {
      const p = s.b[i]!; if (p === '') continue; const own = mine(p, side);
      const rank = Math.floor(i / 8); const adv = (p === 'm' ? rank : p === 'w' ? 7 - rank : 0);
      const edge = i % 8 === 0 || i % 8 === 7 ? 4 : 0;
      const val = isKing(p) ? 300 : 100 + adv * 6 + edge;
      v += own ? val : -val;
    }
    return v;
  },
  view: (s, last) => {
    const squares = [];
    for (let r = 7; r >= 0; r--) for (let f = 0; f < 8; f++) { const p = s.b[r * 8 + f]!; squares.push({ sq: nm(r * 8 + f), piece: p === '' ? null : p, dark: (r + f) % 2 === 0 }); }
    const res = resultOf(s);
    return { cols: 8, rows: 8, squares, legend: { m: 'dark man', K: 'dark king', w: 'light man', W: 'light king' }, turn: res ? null : s.turn, lastMove: last, checkSquare: null, captured: s.captured,
      statusText: res ? (res.winner === 'draw' ? `Draw: ${res.reason}` : `${res.winner === 0 ? 'Dark' : 'Light'} wins: ${res.reason}`) : `${s.turn === 0 ? 'Dark' : 'Light'} to move${allPaths(s).some((p) => p.caps.length) ? ' (you must capture)' : ''}` };
  },
  key: (s) => `${s.turn}|${s.b.map((x) => x || '.').join('')}`,
};

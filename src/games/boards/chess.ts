/** Full chess rules (DT3, BOARDS1): legal moves, check, mate, stalemate, castling, en passant, promotion, 50-move and dead-position draws.
 * Proven against published perft counts in tests/gamesBoardsChess.test.ts. Squares: index = rank*8 + file, rank 0 = rank 1 (white's side). */
import type { BoardEngine, BoardView, GameResult, Side } from './types';
import { FILES } from './types';

export interface ChessState {
  b: string[]; // 64 entries: '' or one of PNBRQK (white) / pnbrqk (black)
  turn: Side; // 0 white, 1 black
  castling: string; // subset of "KQkq" in that order, or ""
  ep: number; // en passant target square index, or -1
  half: number; // plies since a pawn move or capture
  full: number;
  last: string[];
  captured: [string[], string[]]; // [pieces white has captured, pieces black has captured]
}

const isWhite = (p: string): boolean => p !== '' && p === p.toUpperCase();
const colorOf = (p: string): Side => (isWhite(p) ? 0 : 1);
export const sqIdx = (name: string): number => FILES.indexOf(name[0] ?? '') + (Number(name[1]) - 1) * 8;
export const idxName = (i: number): string => `${FILES[i % 8]}${Math.floor(i / 8) + 1}`;

const KN = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KG = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function parseFen(fen: string): ChessState {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) throw new RangeError('bad FEN');
  const b: string[] = new Array(64).fill('');
  const rows = parts[0]!.split('/');
  if (rows.length !== 8) throw new RangeError('bad FEN rows');
  rows.forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') f += Number(ch);
      else { b[(7 - i) * 8 + f] = ch; f += 1; }
    }
    if (f !== 8) throw new RangeError('bad FEN row width');
  });
  return {
    b, turn: parts[1] === 'b' ? 1 : 0, castling: parts[2] === '-' ? '' : parts[2]!,
    ep: parts[3] === '-' ? -1 : sqIdx(parts[3]!), half: Number(parts[4] ?? 0), full: Number(parts[5] ?? 1),
    last: [], captured: [[], []],
  };
}

export function toFen(s: ChessState): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = ''; let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = s.b[r * 8 + f]!;
      if (p === '') empty++; else { if (empty) { row += empty; empty = 0; } row += p; }
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return `${rows.join('/')} ${s.turn === 0 ? 'w' : 'b'} ${s.castling || '-'} ${s.ep < 0 ? '-' : idxName(s.ep)} ${s.half} ${s.full}`;
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** True when square `sq` is attacked by any piece of colour `by`. */
export function attacked(b: readonly string[], sq: number, by: Side): boolean {
  const f = sq % 8; const r = Math.floor(sq / 8);
  const pawn = by === 0 ? 'P' : 'p'; const knight = by === 0 ? 'N' : 'n'; const king = by === 0 ? 'K' : 'k';
  const bishop = by === 0 ? 'B' : 'b'; const rook = by === 0 ? 'R' : 'r'; const queen = by === 0 ? 'Q' : 'q';
  const pr = by === 0 ? r - 1 : r + 1;
  for (const df of [-1, 1]) { const ff = f + df; if (ff >= 0 && ff < 8 && pr >= 0 && pr < 8 && b[pr * 8 + ff] === pawn) return true; }
  for (const [df, dr] of KN) { const ff = f + df!, rr = r + dr!; if (ff >= 0 && ff < 8 && rr >= 0 && rr < 8 && b[rr * 8 + ff] === knight) return true; }
  for (const [df, dr] of KG) { const ff = f + df!, rr = r + dr!; if (ff >= 0 && ff < 8 && rr >= 0 && rr < 8 && b[rr * 8 + ff] === king) return true; }
  for (const [df, dr] of DIAG) {
    let ff = f + df!, rr = r + dr!;
    while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) { const p = b[rr * 8 + ff]!; if (p !== '') { if (p === bishop || p === queen) return true; break; } ff += df!; rr += dr!; }
  }
  for (const [df, dr] of ORTH) {
    let ff = f + df!, rr = r + dr!;
    while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) { const p = b[rr * 8 + ff]!; if (p !== '') { if (p === rook || p === queen) return true; break; } ff += df!; rr += dr!; }
  }
  return false;
}

export function kingSquare(b: readonly string[], side: Side): number { return b.indexOf(side === 0 ? 'K' : 'k'); }
export function inCheck(s: ChessState, side: Side = s.turn): boolean {
  const k = kingSquare(s.b, side);
  return k >= 0 && attacked(s.b, k, side === 0 ? 1 : 0);
}

interface Mv { from: number; to: number; promo: string }
const mvStr = (m: Mv): string => idxName(m.from) + idxName(m.to) + m.promo;

function pseudo(s: ChessState): Mv[] {
  const out: Mv[] = []; const me = s.turn; const b = s.b;
  const add = (from: number, to: number, promo = ''): void => { out.push({ from, to, promo }); };
  for (let i = 0; i < 64; i++) {
    const p = b[i]!; if (p === '' || colorOf(p) !== me) continue;
    const f = i % 8, r = Math.floor(i / 8); const t = p.toUpperCase();
    if (t === 'P') {
      const dir = me === 0 ? 1 : -1; const start = me === 0 ? 1 : 6; const last = me === 0 ? 7 : 0;
      const one = i + dir * 8;
      if (one >= 0 && one < 64 && b[one] === '') {
        if (Math.floor(one / 8) === last) for (const pr of 'qrbn') add(i, one, pr); else add(i, one);
        if (r === start && b[one + dir * 8] === '') add(i, one + dir * 8);
      }
      for (const df of [-1, 1]) {
        const ff = f + df, rr = r + dir; if (ff < 0 || ff > 7 || rr < 0 || rr > 7) continue;
        const to = rr * 8 + ff; const q = b[to]!;
        if ((q !== '' && colorOf(q) !== me) || to === s.ep) { if (rr === last) for (const pr of 'qrbn') add(i, to, pr); else add(i, to); }
      }
    } else if (t === 'N' || t === 'K') {
      for (const [df, dr] of (t === 'N' ? KN : KG)) {
        const ff = f + df!, rr = r + dr!; if (ff < 0 || ff > 7 || rr < 0 || rr > 7) continue;
        const q = b[rr * 8 + ff]!; if (q === '' || colorOf(q) !== me) add(i, rr * 8 + ff);
      }
      if (t === 'K') {
        const base = me === 0 ? 0 : 56; const opp: Side = me === 0 ? 1 : 0;
        if (i === base + 4 && !attacked(b, i, opp)) {
          const ks = me === 0 ? 'K' : 'k', qs = me === 0 ? 'Q' : 'q'; const rk = me === 0 ? 'R' : 'r';
          if (s.castling.includes(ks) && b[base + 7] === rk && b[base + 5] === '' && b[base + 6] === '' && !attacked(b, base + 5, opp) && !attacked(b, base + 6, opp)) add(i, base + 6);
          if (s.castling.includes(qs) && b[base] === rk && b[base + 1] === '' && b[base + 2] === '' && b[base + 3] === '' && !attacked(b, base + 3, opp) && !attacked(b, base + 2, opp)) add(i, base + 2);
        }
      }
    } else {
      const dirs = t === 'B' ? DIAG : t === 'R' ? ORTH : [...DIAG, ...ORTH];
      for (const [df, dr] of dirs) {
        let ff = f + df!, rr = r + dr!;
        while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
          const q = b[rr * 8 + ff]!;
          if (q === '') add(i, rr * 8 + ff); else { if (colorOf(q) !== me) add(i, rr * 8 + ff); break; }
          ff += df!; rr += dr!;
        }
      }
    }
  }
  return out;
}

function applyMv(s: ChessState, m: Mv): ChessState {
  const b = s.b.slice(); const p = b[m.from]!; const t = p.toUpperCase(); const me = s.turn;
  let cap = b[m.to]!; let ep = -1;
  const lastSq = [idxName(m.from), idxName(m.to)];
  if (t === 'P' && m.to === s.ep && cap === '') { const cs = m.to + (me === 0 ? -8 : 8); cap = b[cs]!; b[cs] = ''; lastSq.push(idxName(cs)); }
  b[m.to] = m.promo ? (me === 0 ? m.promo.toUpperCase() : m.promo) : p; b[m.from] = '';
  if (t === 'P' && Math.abs(m.to - m.from) === 16) ep = (m.to + m.from) / 2;
  if (t === 'K' && Math.abs(m.to - m.from) === 2) {
    const base = me === 0 ? 0 : 56;
    if (m.to === base + 6) { b[base + 5] = b[base + 7]!; b[base + 7] = ''; } else { b[base + 3] = b[base]!; b[base] = ''; }
  }
  let castling = s.castling;
  const strip = (chars: string): void => { for (const c of chars) castling = castling.replace(c, ''); };
  if (p === 'K') strip('KQ'); if (p === 'k') strip('kq');
  for (const q of [m.from, m.to]) { if (q === 0) strip('Q'); if (q === 7) strip('K'); if (q === 56) strip('q'); if (q === 63) strip('k'); }
  const captured: [string[], string[]] = [s.captured[0].slice(), s.captured[1].slice()];
  if (cap !== '') captured[me].push(cap);
  return { b, turn: me === 0 ? 1 : 0, castling, ep, half: t === 'P' || cap !== '' ? 0 : s.half + 1, full: s.full + (me === 1 ? 1 : 0), last: lastSq, captured };
}

export function legalMoves(s: ChessState): string[] {
  const out: string[] = [];
  for (const m of pseudo(s)) {
    const n = applyMv(s, m); const k = kingSquare(n.b, s.turn);
    if (k >= 0 && attacked(n.b, k, s.turn === 0 ? 1 : 0)) continue;
    out.push(mvStr(m));
  }
  return out;
}

export function applyMove(s: ChessState, move: string): ChessState {
  const m: Mv = { from: sqIdx(move.slice(0, 2)), to: sqIdx(move.slice(2, 4)), promo: move.slice(4, 5) };
  if (!legalMoves(s).includes(move)) throw new RangeError(`illegal move ${move}`);
  return applyMv(s, m);
}

export function perft(s: ChessState, depth: number): number {
  if (depth === 0) return 1;
  const moves = legalMoves(s);
  if (depth === 1) return moves.length;
  let n = 0;
  for (const mv of moves) n += perft(applyMove(s, mv), depth - 1);
  return n;
}

function insufficient(b: readonly string[]): boolean {
  const rest = b.filter((p) => p !== '' && p.toUpperCase() !== 'K').map((p) => p.toUpperCase());
  if (rest.length === 0) return true;
  if (rest.length === 1 && (rest[0] === 'B' || rest[0] === 'N')) return true;
  return false;
}

export function chessResult(s: ChessState, repeats = 1): GameResult | null {
  const moves = legalMoves(s);
  if (moves.length === 0) return inCheck(s) ? { winner: s.turn === 0 ? 1 : 0, reason: 'checkmate' } : { winner: 'draw', reason: 'stalemate' };
  if (insufficient(s.b)) return { winner: 'draw', reason: 'not enough pieces to checkmate' };
  if (s.half >= 100) return { winner: 'draw', reason: 'fifty moves without a capture or pawn move' };
  if (repeats >= 3) return { winner: 'draw', reason: 'the same position three times' };
  return null;
}

const VALUE: Record<string, number> = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
export function material(b: readonly string[], side: Side): number {
  let v = 0;
  for (const p of b) if (p !== '') v += (colorOf(p) === side ? 1 : -1) * (VALUE[p.toUpperCase()] ?? 0);
  return v;
}
function evalChess(s: ChessState, side: Side): number {
  let v = material(s.b, side);
  for (let i = 0; i < 64; i++) { // small centre and advancement bonus so the engine does not shuffle
    const p = s.b[i]!; if (p === '') continue;
    const f = i % 8, r = Math.floor(i / 8); const c = 3.5 - Math.max(Math.abs(f - 3.5), Math.abs(r - 3.5));
    let bonus = p.toUpperCase() === 'K' ? 0 : c * 4;
    if (p.toUpperCase() === 'P') bonus += (colorOf(p) === 0 ? r : 7 - r) * 6;
    v += (colorOf(p) === side ? 1 : -1) * bonus;
  }
  return v;
}

const LEGEND: Record<string, string> = { K: 'white king', Q: 'white queen', R: 'white rook', B: 'white bishop', N: 'white knight', P: 'white pawn', k: 'black king', q: 'black queen', r: 'black rook', b: 'black bishop', n: 'black knight', p: 'black pawn' };

export function chessView(s: ChessState, lastMove: string[], result: GameResult | null): BoardView {
  const squares = [];
  for (let r = 7; r >= 0; r--) for (let f = 0; f < 8; f++) {
    const p = s.b[r * 8 + f]!; squares.push({ sq: idxName(r * 8 + f), piece: p === '' ? null : p, dark: (r + f) % 2 === 0 });
  }
  const check = inCheck(s) ? idxName(kingSquare(s.b, s.turn)) : null;
  let statusText = `${s.turn === 0 ? 'White' : 'Black'} to move${check ? ', in check' : ''}`;
  if (result) statusText = result.winner === 'draw' ? `Draw: ${result.reason}` : `${result.winner === 0 ? 'White' : 'Black'} wins by ${result.reason}`;
  return { cols: 8, rows: 8, squares, legend: LEGEND, turn: result ? null : s.turn, lastMove, checkSquare: result && result.winner === 'draw' ? null : check, captured: s.captured, statusText };
}

export const chessEngine: BoardEngine<ChessState> = {
  id: 'chess',
  initial: () => parseFen(START_FEN),
  turn: (s) => s.turn,
  moves: (s) => legalMoves(s),
  tapPath: (_s, m) => [m.slice(0, 2), m.slice(2, 4)],
  apply: (s, m) => applyMove(s, m),
  result: (s) => chessResult(s),
  evaluate: (s, side) => evalChess(s, side),
  view: (s, last) => chessView(s, last, chessResult(s)),
  key: (s) => toFen(s).split(' ').slice(0, 4).join(' '),
};

/** Moves that give checkmate, from the position (used by the puzzle generators and tests). */
export function matingMoves(s: ChessState): string[] {
  return legalMoves(s).filter((m) => { const n = applyMove(s, m); return legalMoves(n).length === 0 && inCheck(n); });
}

/** First moves after which the side to move forces checkmate within `n` of its own moves, whatever the opponent replies. Brute force, no pruning, so it is a plain oracle. */
export function forcedMateFirstMoves(s: ChessState, n: number): string[] {
  const me = s.turn; const win: string[] = [];
  const wins = (st: ChessState, left: number): boolean => {
    for (const m of legalMoves(st)) {
      const nx = applyMove(st, m); const replies = legalMoves(nx);
      if (replies.length === 0) { if (inCheck(nx)) return true; continue; }
      if (left <= 1) continue;
      if (replies.every((r) => wins(applyMove(nx, r), left - 1))) return true;
    }
    return false;
  };
  for (const m of legalMoves(s)) {
    const nx = applyMove(s, m); const replies = legalMoves(nx);
    let ok = false;
    if (replies.length === 0) ok = inCheck(nx) && nx.turn !== me;
    else if (n > 1) ok = replies.every((r) => wins(applyMove(nx, r), n - 1));
    if (ok) win.push(m);
  }
  return win;
}

/** Captures first, biggest victim first: makes alpha-beta cut sooner. Never removes a move. */
export function chessOrder(s: ChessState, moves: string[]): string[] {
  const score = (m: string): number => { const t = s.b[sqIdx(m.slice(2, 4))]!; return (t === '' ? 0 : (VALUE[t.toUpperCase()] ?? 0) + 1) + (m.length === 5 ? 800 : 0); };
  return moves.slice().sort((a, b) => score(b) - score(a));
}

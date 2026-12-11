/** AXON Games boards: the ONE door a screen uses for real boards (DT3, BOARDS1). Pure logic: no screen, no storage, no timers, no Math.random.
 * Eleven games get a real board: five are played against AXON (chess, draughts, go, reversi, hex), four are puzzles (checkmate in one, checkmate in two, tactics, endgame),
 * one is a memory test (chess position memory) and one is played blind (blindfold chess). Every random choice comes from the `seed` the screen passes, so a round replays exactly. */
import { createSeededRandom } from '../random';
import type { BoardEngine, BoardView, GameResult, Side } from './types';
import { chessEngine, chessOrder, chessResult, chessView, applyMove as chessApply, legalMoves as chessLegal, parseFen, toFen, inCheck, sqIdx, START_FEN } from './chess';
import type { ChessState } from './chess';
import { reversiEngine } from './reversi';
import { hexEngine } from './hex';
import { draughtsEngine } from './draughts';
import { goEngine } from './go';
import { chooseMove, searchBest } from './search';
import { makeMateInOne, tacticValues } from './chessPuzzles';
import { ENDGAME_BANK, MATE2_BANK, TACTIC_BANK } from './chessBank';

export type { BoardView, BoardSquare, GameResult, Side } from './types';
export const BOARD_TIER_COUNT = 15;
export const BOARD_LEVELS = 3;

export const BOARD_GAME_IDS = ['chess', 'draughts', 'go', 'reversi', 'hex', 'checkmate-in-one', 'checkmate-in-two', 'chess-tactics', 'chess-endgame-challenge', 'chess-position-memory', 'blindfold-chess'] as const;
export type BoardGameId = (typeof BOARD_GAME_IDS)[number];
export type BoardMode = 'match' | 'puzzle' | 'recall' | 'blindfold';
const MODE: Record<BoardGameId, BoardMode> = {
  chess: 'match', draughts: 'match', go: 'match', reversi: 'match', hex: 'match',
  'checkmate-in-one': 'puzzle', 'checkmate-in-two': 'puzzle', 'chess-tactics': 'puzzle', 'chess-endgame-challenge': 'puzzle',
  'chess-position-memory': 'recall', 'blindfold-chess': 'blindfold',
};
export const isBoardGame = (id: string): id is BoardGameId => (BOARD_GAME_IDS as readonly string[]).includes(id);
export const boardModeOf = (id: BoardGameId): BoardMode => MODE[id];

/** One honest sentence per board game for the game page (replaces the old "no playable board" note once the screen uses boards). */
export const BOARD_NOTES: Record<BoardGameId, string> = {
  chess: 'A full game against AXON: all the rules, castling, en passant and promotion. A win counts as a correct result; a draw does not.',
  draughts: 'English draughts (checkers). Captures are compulsory. A win counts as correct.',
  go: 'Go on a small board with area scoring and komi. Ko is the simple kind (no repeating the position just before). A win counts as correct.',
  reversi: 'Reversi on the 8 by 8 board. If you have no move you pass. A win counts as correct.',
  hex: 'Hex with no swap rule. Orange joins top and bottom, Light joins left and right. A win counts as correct.',
  'checkmate-in-one': 'White to move on a real board: play the move that checkmates.',
  'checkmate-in-two': 'White to move: play a first move that forces checkmate on the next move, whatever Black replies.',
  'chess-tactics': 'White to move: find the move that wins material by force, checked three plies deep.',
  'chess-endgame-challenge': 'Endgames with a lone black king: deliver mate, or find the forcing first move.',
  'chess-position-memory': 'Study a real position, then answer a question about it from memory.',
  'blindfold-chess': 'No board is shown. Follow the moves in your head, then answer.',
};

// ---- engines and their search settings ---------------------------------------------------------------------------------------

interface Setup { engine: BoardEngine<any>; maxDepth: number; nodeCap: number; candidates?: (s: any, moves: string[]) => string[] }
function hexNear(s: { n: number; b: number[] }, moves: string[]): string[] {
  if (!s.b.some((v) => v !== 0)) return moves.filter((m) => m === `${'abcdefghijk'[Math.floor(s.n / 2)]}${Math.floor(s.n / 2) + 1}`);
  const near = new Set<string>();
  const nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1], [2, -1], [-2, 1], [1, 1], [-1, -1], [1, -2], [-1, 2]];
  s.b.forEach((v, i) => { if (v === 0) return; const f = i % s.n, r = Math.floor(i / s.n); for (const [df, dr] of nb) { const ff = f + df!, rr = r + dr!; if (ff >= 0 && ff < s.n && rr >= 0 && rr < s.n) near.add(`${'abcdefghijk'[ff]}${rr + 1}`); } });
  const out = moves.filter((m) => near.has(m)); return out.length ? out : moves;
}
function goSensible(s: { n: number; b: number[]; turn: Side }, moves: string[]): string[] {
  const me = s.turn + 1; const f = (m: string): number => 'abcdefghi'.indexOf(m[0]!) + (Number(m.slice(1)) - 1) * s.n;
  const out = moves.filter((m) => {
    if (m === 'pass') return false;
    const i = f(m); const x = i % s.n, y = Math.floor(i / s.n); const ns: number[] = [];
    if (x > 0) ns.push(i - 1); if (x < s.n - 1) ns.push(i + 1); if (y > 0) ns.push(i - s.n); if (y < s.n - 1) ns.push(i + s.n);
    return !ns.every((q) => s.b[q] === me); // never fill your own eye-like point
  });
  return out.length ? out.concat(['pass']) : moves;
}
const SETUP: Record<'chess' | 'draughts' | 'go' | 'reversi' | 'hex', Setup> = {
  chess: { engine: chessEngine, maxDepth: 3, nodeCap: 9000, candidates: chessOrder },
  draughts: { engine: draughtsEngine, maxDepth: 4, nodeCap: 40000 },
  go: { engine: goEngine, maxDepth: 2, nodeCap: 3000, candidates: goSensible },
  reversi: { engine: reversiEngine, maxDepth: 3, nodeCap: 40000 },
  hex: { engine: hexEngine, maxDepth: 2, nodeCap: 2500, candidates: hexNear },
};
const MATCH_IDS = ['chess', 'draughts', 'go', 'reversi', 'hex'] as const;
type MatchId = (typeof MATCH_IDS)[number];

/** Board size by tier for the games that have sizes. */
export function boardSizeFor(gameId: BoardGameId, tier: number): number | undefined {
  if (gameId === 'go') return tier <= 5 ? 5 : tier <= 10 ? 7 : 9;
  if (gameId === 'hex') return tier <= 3 ? 5 : tier <= 7 ? 7 : tier <= 11 ? 9 : 11;
  return undefined;
}
function checkBounds(tier: number, level: number): void {
  if (!Number.isInteger(tier) || tier < 1 || tier > BOARD_TIER_COUNT) throw new RangeError('tier 1 to 15');
  if (!Number.isInteger(level) || level < 1 || level > BOARD_LEVELS) throw new RangeError('level 1 to 3');
}

// ---- matches (played against AXON) -------------------------------------------------------------------------------------------

export interface BoardMatch {
  kind: 'board-match';
  gameId: MatchId; tier: number; level: number; size: number | undefined;
  /** The side the player controls. Level 2 puts the player on the second side, so AXON moves first. */
  humanSide: Side;
  state: unknown; history: string[]; lastMove: string[]; repeats: Record<string, number>; resigned: boolean; seed: number;
  rule: string; steps: string[];
}
const RULES: Record<MatchId, string> = {
  chess: 'Checkmate the other king. A move may not leave your own king in check.',
  draughts: 'Capture all the other pieces or leave them no move. If you can capture, you must.',
  go: 'Surround stones to capture them. The side with more area (stones plus surrounded space plus komi) wins.',
  reversi: 'Place a disc so it traps a line of the other colour between two of yours; trapped discs flip. Most discs at the end wins.',
  hex: 'Join your two sides with an unbroken chain of stones. One side always wins; there are no draws.',
};
const STEPS: Record<MatchId, string[]> = {
  chess: ['Tap a piece, then tap where it goes.', 'When a pawn reaches the last row, choose what it becomes.', 'Draws: stalemate, three repeats, fifty quiet moves, or too few pieces.'],
  draughts: ['Tap a piece, then each square it jumps to.', 'A jump must continue if it can.', 'A man that reaches the far row becomes a king.'],
  go: ['Tap an empty point to place a stone.', 'Tap Pass when you have no useful move; two passes in a row end the game.', 'You may not place a stone with no liberties unless it captures.'],
  reversi: ['Tap a highlighted square.', 'If you have no legal square you must pass.', 'The game ends when neither side can move.'],
  hex: ['Tap an empty hexagon to place a stone.', 'Orange goes first and joins top to bottom.', 'Light joins left to right.'],
};

const repKey = (m: Pick<BoardMatch, 'gameId'>, state: unknown): string => SETUP[m.gameId].engine.key(state);

export function createMatch(gameId: string, tier: number, level: number, seed: number): BoardMatch {
  if (!(MATCH_IDS as readonly string[]).includes(gameId)) throw new RangeError(`${gameId} is not a played board game`);
  checkBounds(tier, level);
  const id = gameId as MatchId; const size = boardSizeFor(id, tier); const state = SETUP[id].engine.initial(size);
  const match: BoardMatch = { kind: 'board-match', gameId: id, tier, level, size, humanSide: level === 2 ? 1 : 0, state, history: [], lastMove: [], repeats: { [repKey({ gameId: id }, state)]: 1 }, resigned: false, seed, rule: RULES[id], steps: STEPS[id] };
  return match;
}
const eng = (m: BoardMatch): BoardEngine<any> => SETUP[m.gameId].engine;

export function matchResult(m: BoardMatch): GameResult | null {
  if (m.resigned) return { winner: m.humanSide === 0 ? 1 : 0, reason: 'resignation' };
  if (m.gameId === 'chess') return chessResult(m.state as ChessState, m.repeats[repKey(m, m.state)] ?? 1);
  return eng(m).result(m.state);
}
export function matchLegalMoves(m: BoardMatch): string[] { return matchResult(m) ? [] : eng(m).moves(m.state); }
export const humanToMove = (m: BoardMatch): boolean => !matchResult(m) && eng(m).turn(m.state) === m.humanSide;
export function matchView(m: BoardMatch): BoardView {
  const res = matchResult(m);
  if (m.gameId === 'chess') {
    const v = chessView(m.state as ChessState, m.lastMove, res);
    return { ...v, statusText: m.resigned ? 'You resigned' : v.statusText };
  }
  const v = eng(m).view(m.state, m.lastMove);
  return m.resigned ? { ...v, turn: null, statusText: 'You resigned' } : { ...v, turn: res ? null : v.turn, statusText: res ? v.statusText : v.statusText };
}

/** What a tap sequence means: `next` are the squares worth highlighting, `complete` the moves finished by exactly these taps (more than one for a chess promotion). */
export function tapCandidates(m: BoardMatch, taps: string[]): { next: string[]; complete: string[]; partial: string[] } {
  const moves = matchLegalMoves(m); const e = eng(m);
  const next = new Set<string>(); const complete: string[] = []; const partial: string[] = [];
  for (const mv of moves) {
    const path = e.tapPath(m.state, mv);
    if (path.length < taps.length || taps.some((t, i) => path[i] !== t)) continue;
    if (path.length === taps.length) complete.push(mv); else { partial.push(mv); next.add(path[taps.length]!); }
  }
  return { next: [...next], complete, partial };
}

export function playHuman(m: BoardMatch, move: string): BoardMatch {
  if (!humanToMove(m)) throw new RangeError('it is not the player\'s turn');
  return playMove(m, move);
}
export function playMove(m: BoardMatch, move: string): BoardMatch {
  const e = eng(m); if (matchResult(m)) throw new RangeError('the game is over');
  const state = e.apply(m.state, move);
  const key = repKey(m, state); const repeats = { ...m.repeats, [key]: (m.repeats[key] ?? 0) + 1 };
  const last = m.gameId === 'chess' ? (state as ChessState).last : (state as { last: string[] }).last;
  return { ...m, state, history: [...m.history, move], lastMove: last ?? [], repeats };
}
/** AXON's reply, deterministic for the match seed and move number. Throws if it is not AXON's turn. */
export function aiMove(m: BoardMatch): { match: BoardMatch; move: string } {
  if (matchResult(m) || eng(m).turn(m.state) === m.humanSide) throw new RangeError('it is not AXON\'s turn');
  const s = SETUP[m.gameId]; const rng = createSeededRandom(m.seed * 7919 + m.history.length * 104729 + 17);
  const move = chooseMove(s.engine, m.state, m.tier, rng, s.candidates, s.maxDepth, s.nodeCap);
  return { match: playMove(m, move), move };
}
/** A hint: the best move AXON sees for the player at a fixed depth. Never changes the match and never counts against the result. */
export function hint(m: BoardMatch): string {
  if (!humanToMove(m)) throw new RangeError('no hint when it is not the player\'s turn');
  const s = SETUP[m.gameId]; const rng = createSeededRandom(m.seed + m.history.length);
  return searchBest(s.engine, m.state, Math.min(2, s.maxDepth), s.nodeCap, rng, s.candidates).move;
}
export function resign(m: BoardMatch): BoardMatch { return { ...m, resigned: true }; }
export interface MatchOutcome { finished: boolean; correct: boolean; summary: string }
/** `correct` is true only for a win by the player: it is what recordResult() takes. */
export function matchOutcome(m: BoardMatch): MatchOutcome {
  const r = matchResult(m); if (!r) return { finished: false, correct: false, summary: 'The game is still running.' };
  if (r.winner === 'draw') return { finished: true, correct: false, summary: `Draw: ${r.reason}.` };
  const won = r.winner === m.humanSide;
  return { finished: true, correct: won, summary: won ? `You won: ${r.reason}.` : `AXON won: ${r.reason}.` };
}

// ---- one-move puzzles ----------------------------------------------------------------------------------------------------------

export interface BoardPuzzleRound {
  kind: 'board-puzzle'; gameId: BoardGameId; tier: number; level: number; prompt: string; fen: string; view: BoardView;
  /** Every accepted first move (long algebraic, e.g. "d5d8", promotions "e7e8q"). The screen must NOT show these before the player answers. */
  solutions: string[]; legal: string[]; rule: string; steps: string[]; seed: number;
}
const pickIdx = (rng: () => number, n: number): number => Math.floor(rng() * n);
function puzzleView(fen: string): { s: ChessState; view: BoardView } { const s = parseFen(fen); return { s, view: chessView(s, [], chessResult(s)) }; }

export function startPuzzle(gameId: string, tier: number, level: number, seed: number): BoardPuzzleRound {
  checkBounds(tier, level);
  const rng = createSeededRandom(seed * 31 + tier * 1009 + level * 15485863);
  let fen: string; let solutions: string[]; let prompt: string; let rule: string; let steps: string[];
  if (gameId === 'checkmate-in-one') {
    const p = makeMateInOne(rng, tier); fen = p.fen; solutions = p.solutions; prompt = 'White to move. Play the move that gives checkmate.';
    rule = 'Checkmate means the king is attacked and no legal move escapes.'; steps = ['Look at every check White can give.', 'For each check, ask: can Black capture, block or step away?', 'Play the check where the answer is no.'];
  } else if (gameId === 'checkmate-in-two') {
    const band = tier <= 5 ? 0 : tier <= 10 ? 1 : 2; const bank = MATE2_BANK[band]!; const row = bank[pickIdx(rng, bank.length)]!;
    fen = row[0]; solutions = [...row[1]]; prompt = 'White to move. Find a first move that forces checkmate on your next move, whatever Black replies.';
    rule = 'A forced mate in two: your first move leaves Black only replies after which you have a mating move.'; steps = ['List the checks and the quiet moves that take away escape squares.', 'For your candidate, try EVERY Black reply.', 'If each reply allows mate, the candidate is right.'];
  } else if (gameId === 'chess-endgame-challenge') {
    const band = tier <= 7 ? 0 : 1; const bank = ENDGAME_BANK[band]!; const row = bank[pickIdx(rng, bank.length)]!;
    fen = row[0]; solutions = [...row[1]];
    prompt = band === 0 ? 'Endgame. White to move: deliver checkmate.' : 'Endgame. White to move: find a first move that forces checkmate on the next move.';
    rule = 'Against a lone king, drive it to the edge and take away its squares; watch out for stalemate.'; steps = ['Find where the black king can still go.', 'Use your pieces to cut those squares off.', 'Check that Black is not left with no move and no check (stalemate).'];
  } else if (gameId === 'chess-tactics') {
    const row = TACTIC_BANK[pickIdx(rng, TACTIC_BANK.length)]!; fen = row[0]; solutions = [...row[1]];
    prompt = 'White to move. Find the move that wins material by force.'; rule = 'A tactic wins material by force: look at captures, checks and double attacks, and see what Black can reply.';
    steps = ['Check every capture and every check first.', 'Look for one move that attacks two things at once.', 'Test the best reply Black has before you commit.'];
  } else throw new RangeError(`${gameId} is not a puzzle board game`);
  const { s, view } = puzzleView(fen);
  return { kind: 'board-puzzle', gameId: gameId as BoardGameId, tier, level, prompt, fen, view, solutions, legal: chessLegal(s), rule, steps, seed };
}
export function moveWords(move: string): string {
  const p = move.length === 5 ? ` (becomes a ${({ q: 'queen', r: 'rook', b: 'bishop', n: 'knight' } as Record<string, string>)[move[4]!] ?? 'piece'})` : '';
  return `${move.slice(0, 2)} to ${move.slice(2, 4)}${p}`;
}
export function checkPuzzleMove(r: BoardPuzzleRound, move: string): { correct: boolean; legal: boolean; expected: string; explanation: string } {
  const legal = r.legal.includes(move); const correct = r.solutions.includes(move);
  const expected = r.solutions.map(moveWords).join(' or ');
  let explanation: string;
  if (!legal) explanation = 'That is not a legal move here.';
  else if (r.gameId === 'checkmate-in-one' || (r.gameId === 'chess-endgame-challenge' && r.solutions.every((x) => { const n = chessApply(parseFen(r.fen), x); return chessLegal(n).length === 0 && inCheck(n); }))) {
    explanation = correct ? `${moveWords(move)} is checkmate: the king is attacked and has no legal reply.` : `${moveWords(move)} is not checkmate. Mating move: ${expected}.`;
  } else if (r.gameId === 'chess-tactics') {
    explanation = correct ? `${moveWords(move)} is the best of three plies of play: it wins the most material.` : `${moveWords(move)} does not win as much. The best move is ${expected}.`;
  } else explanation = correct ? `${moveWords(move)} forces checkmate on the next move, whatever Black replies.` : `${moveWords(move)} does not force mate in two. A move that does: ${expected}.`;
  return { correct, legal, expected, explanation };
}

// ---- memory and blindfold ------------------------------------------------------------------------------------------------------

export interface BoardRecallRound {
  kind: 'board-recall' | 'board-blindfold'; gameId: BoardGameId; tier: number; level: number; view: BoardView | null;
  /** Recall: show the board for this long, then hide it. Blindfold: 0 (no board is ever shown). */
  memorizeMs: number;
  /** Blindfold only: the moves to follow, one line per full move, plain words. */
  moveLines: string[];
  question: string; choices: string[]; answer: string; rule: string; steps: string[]; seed: number;
}
const NAMES: Record<string, string> = { K: 'white king', Q: 'white queen', R: 'white rook', B: 'white bishop', N: 'white knight', P: 'white pawn', k: 'black king', q: 'black queen', r: 'black rook', b: 'black bishop', n: 'black knight', p: 'black pawn' };
function playout(rng: () => number, plies: number): { s: ChessState; moves: string[] } {
  for (let tries = 0; tries < 50; tries++) {
    let s = parseFen(START_FEN); const moves: string[] = []; let ok = true;
    for (let i = 0; i < plies; i++) {
      const ms = chessLegal(s); if (!ms.length) { ok = false; break; }
      const caps = ms.filter((mm) => s.b[sqIdx(mm.slice(2, 4))] !== '');
      const mv = rng() < 0.3 && caps.length ? caps[pickIdx(rng, caps.length)]! : ms[pickIdx(rng, ms.length)]!;
      moves.push(mv); s = chessApply(s, mv);
    }
    if (ok && chessLegal(s).length) return { s, moves };
  }
  throw new Error('could not build a position');
}
function questionFor(rng: () => number, s: ChessState, level: number): { question: string; choices: string[]; answer: string; rule: string } {
  const occupied = s.b.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
  const nameOf = (i: number): string => `${'abcdefgh'[i % 8]}${Math.floor(i / 8) + 1}`;
  if (level === 1) {
    const i = occupied[pickIdx(rng, occupied.length)]!; const answer = NAMES[s.b[i]!]!;
    const pool = Object.values(NAMES).filter((n) => n !== answer); const ch = new Set<string>([answer]);
    while (ch.size < 4) ch.add(pool[pickIdx(rng, pool.length)]!);
    return { question: `Which piece stood on ${nameOf(i)}?`, choices: shuffle(rng, [...ch]), answer, rule: 'Name the piece that was on that square.' };
  }
  if (level === 2) {
    const count: Record<string, number> = {}; for (const p of s.b) if (p) count[p] = (count[p] ?? 0) + 1;
    const singles = Object.keys(count).filter((p) => count[p] === 1 && 'QqKk'.includes(p));
    const p = singles[pickIdx(rng, singles.length)]!; const at = s.b.indexOf(p); const ch = new Set<string>([nameOf(at)]);
    while (ch.size < 4) ch.add(nameOf(pickIdx(rng, 64)));
    return { question: `On which square was the ${NAMES[p]}?`, choices: shuffle(rng, [...ch]), answer: nameOf(at), rule: 'Name the square the piece stood on.' };
  }
  const nonPawn = s.b.filter((p) => p && p === p.toUpperCase() && p !== 'P' && p !== 'K').length; const ch = new Set<string>([String(nonPawn)]);
  for (const d of [1, -1, 2, -2, 3]) { if (nonPawn + d >= 0) ch.add(String(nonPawn + d)); if (ch.size >= 4) break; }
  return { question: 'How many White pieces were there, not counting pawns and the king?', choices: [...ch].sort((a, b) => Number(a) - Number(b)), answer: String(nonPawn), rule: 'Count the pieces of one colour, leaving out pawns and the king.' };
}
function shuffle<T>(rng: () => number, xs: T[]): T[] { const a = xs.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; } return a; }

export function startRecall(gameId: string, tier: number, level: number, seed: number): BoardRecallRound {
  checkBounds(tier, level);
  const rng = createSeededRandom(seed * 131 + tier * 7727 + level * 1299709);
  if (gameId === 'chess-position-memory') {
    const { s } = playout(rng, 6 + tier * 3); const q = questionFor(rng, s, level);
    return { kind: 'board-recall', gameId, tier, level, view: chessView(s, [], null), memorizeMs: Math.max(3000, 12000 - tier * 500), moveLines: [], ...q, steps: ['Group the pieces by area: king side, queen side, centre.', 'Notice pawn chains and pieces that attack each other.', 'Answer from what you saw, not from what looks likely.'], seed };
  }
  if (gameId === 'blindfold-chess') {
    const plies = Math.min(30, 4 + tier + level * 2); const { s, moves } = playout(rng, plies);
    const lines: string[] = [];
    for (let i = 0; i < moves.length; i += 2) lines.push(`${i / 2 + 1}. ${moveWords(moves[i]!)}${moves[i + 1] ? `, then ${moveWords(moves[i + 1]!)}` : ''}`);
    let q = questionFor(rng, s, 1);
    if (level === 2) { const chk = inCheck(s); q = { question: `After the last move, is the ${s.turn === 0 ? 'White' : 'Black'} king in check?`, choices: ['Yes', 'No'], answer: chk ? 'Yes' : 'No', rule: 'Replay the moves in your head and look at the king.' }; }
    if (level === 3) q = questionFor(rng, s, 3);
    return { kind: 'board-blindfold', gameId, tier, level, view: null, memorizeMs: 0, moveLines: lines, ...q, steps: ['Start from the usual opening position.', 'Update one piece at a time; say each move to yourself.', 'Captured pieces leave the board.'], seed };
  }
  throw new RangeError(`${gameId} is not a recall board game`);
}
export function checkRecall(r: BoardRecallRound, choice: string): { correct: boolean; expected: string; explanation: string } {
  const correct = choice.trim().toLowerCase() === r.answer.toLowerCase();
  return { correct, expected: r.answer, explanation: correct ? `Yes: ${r.answer}.` : `The answer was ${r.answer}.` };
}

export type BoardRound = BoardMatch | BoardPuzzleRound | BoardRecallRound;
/** Start any board game by id. */
export function startBoardRound(gameId: string, tier: number, level: number, seed: number): BoardRound {
  if (!isBoardGame(gameId)) throw new RangeError(`${gameId} has no board`);
  switch (boardModeOf(gameId)) {
    case 'match': return createMatch(gameId, tier, level, seed);
    case 'puzzle': return startPuzzle(gameId, tier, level, seed);
    default: return startRecall(gameId, tier, level, seed);
  }
}
export { toFen, tacticValues };

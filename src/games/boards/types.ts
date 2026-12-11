/** AXON Games boards: shared shapes (DT3, BOARDS1). Pure logic: no screen, no storage, no timers, no Math.random. */

export type Side = 0 | 1; // 0 moves first (chess white, draughts dark, go black, reversi black, hex red)

export interface BoardSquare {
  /** Algebraic id such as "e4". Files are letters from the left, ranks are numbers from the BOTTOM (rank 1 is the bottom row on screen). */
  sq: string;
  /** Piece code (see the game's legend) or null when empty. */
  piece: string | null;
  /** True for the dark squares of a checkered board; false for light squares or boards with no checkering. */
  dark: boolean;
}

export interface BoardView {
  cols: number;
  rows: number;
  /** Row-major from the TOP row of the screen (highest rank) to the bottom; each row left to right. */
  squares: BoardSquare[];
  /** Plain words for each piece code a screen may meet in this game. */
  legend: Record<string, string>;
  /** The side to move, or null when the game is over. */
  turn: Side | null;
  /** The squares the last move touched (from, to, and any captured squares), for a quiet highlight. */
  lastMove: string[];
  /** Chess only: the square of a king that is in check, else null. */
  checkSquare: string | null;
  /** Captured pieces held by each side, in plain piece codes (chess, draughts). */
  captured: [string[], string[]];
  /** Short honest status line, e.g. "White to move", "Check", "Black wins by checkmate". */
  statusText: string;
}

export interface GameResult {
  winner: Side | 'draw';
  reason: string;
}

/** One board game as a pure engine. A state is immutable: apply() returns a new state. */
export interface BoardEngine<S> {
  id: string;
  /** Fresh start position. `size` is used by Go and Hex only. */
  initial(size?: number): S;
  turn(state: S): Side;
  /** Every legal move as a string id. Empty when the game is over. */
  moves(state: S): string[];
  /** The squares a human taps, in order, to enter this move (e.g. chess ["e2","e4"], draughts a jump path, Go/Reversi/Hex one square, "pass" has an empty path). */
  tapPath(state: S, move: string): string[];
  apply(state: S, move: string): S;
  result(state: S): GameResult | null;
  /** Static score from `side`'s point of view; larger is better for that side. */
  evaluate(state: S, side: Side): number;
  view(state: S, lastMove: string[]): BoardView;
  /** A short key that is equal for equal positions (used for repetition and ko). */
  key(state: S): string;
}

export const FILES = 'abcdefghijklmnopqrstuvwxyz';
export const sqName = (file: number, rank: number): string => `${FILES[file]}${rank + 1}`; // rank 0 = bottom
export function sqParse(sq: string): { file: number; rank: number } {
  const file = FILES.indexOf(sq[0] ?? '');
  const rank = Number(sq.slice(1)) - 1;
  if (file < 0 || !Number.isInteger(rank) || rank < 0) throw new RangeError(`bad square ${sq}`);
  return { file, rank };
}

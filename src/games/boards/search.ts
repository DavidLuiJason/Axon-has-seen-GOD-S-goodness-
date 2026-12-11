/** AXON Games boards: opponent strength (DT3, BOARDS1). One alpha-beta search for every board game, strength set by tier (1 to 15), deterministic for a given random source. */
import type { BoardEngine } from './types';

export interface AiProfile { depth: number; blunder: number; nodeCap: number }

/** Tier 1 plays almost at random; tier 15 searches four plies. `blunder` is the chance of choosing a random legal move instead of the best. */
export function aiProfile(tier: number, maxDepth = 4, nodeCap = 40000): AiProfile {
  if (!Number.isInteger(tier) || tier < 1 || tier > 15) throw new RangeError('tier 1 to 15');
  const depth = Math.min(maxDepth, tier <= 4 ? 1 : tier <= 9 ? 2 : tier <= 13 ? 3 : 4);
  const blunder = Math.max(0, Math.round((0.6 - 0.05 * tier) * 100) / 100);
  return { depth, blunder, nodeCap };
}

const WIN = 100000;

export function searchBest<S>(engine: BoardEngine<S>, state: S, depth: number, nodeCap: number, rng: () => number, candidates?: (s: S, moves: string[]) => string[]): { move: string; score: number } {
  let nodes = 0;
  const side = engine.turn(state);
  const neg = (s: S, d: number, alpha: number, beta: number, ply: number): number => {
    nodes++;
    const res = engine.result(s);
    if (res) return res.winner === 'draw' ? 0 : (res.winner === engine.turn(s) ? WIN - ply : -WIN + ply);
    if (d === 0 || nodes > nodeCap) return engine.evaluate(s, engine.turn(s));
    let best = -Infinity;
    let moves = engine.moves(s); if (candidates) moves = candidates(s, moves);
    for (const m of moves) {
      const v = -neg(engine.apply(s, m), d - 1, -beta, -alpha, ply + 1);
      if (v > best) best = v; if (best > alpha) alpha = best; if (alpha >= beta) break;
    }
    return best;
  };
  let moves = engine.moves(state); if (candidates) moves = candidates(state, moves);
  if (moves.length === 0) throw new RangeError('no legal move');
  // shuffle so equal scores are not always resolved the same way
  const order = moves.slice(); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
  let bestMove = order[0]!; let bestScore = -Infinity;
  for (const m of order) {
    const v = -neg(engine.apply(state, m), depth - 1, -WIN * 2, WIN * 2, 1);
    if (v > bestScore) { bestScore = v; bestMove = m; }
  }
  void side;
  return { move: bestMove, score: bestScore };
}

export function chooseMove<S>(engine: BoardEngine<S>, state: S, tier: number, rng: () => number, candidates?: (s: S, moves: string[]) => string[], maxDepth = 4, nodeCap = 40000): string {
  const p = aiProfile(tier, maxDepth, nodeCap); const all = engine.moves(state);
  if (all.length === 0) throw new RangeError('no legal move');
  if (all.length > 1 && rng() < p.blunder) {
    const nonPass = all.filter((m) => m !== 'pass'); const pool = nonPass.length ? nonPass : all;
    return pool[Math.floor(rng() * pool.length)]!;
  }
  return searchBest(engine, state, p.depth, p.nodeCap, rng, candidates).move;
}

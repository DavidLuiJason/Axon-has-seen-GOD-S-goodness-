// PERMISSION TIE RULE (owner decision 2026-11-26). When two rules give different permissions for the same action (one says ALLOW, another
// says NEVER), the strictest wins (NEVER beats ASK, ASK beats ALLOW) AND the clash is never settled quietly: it is returned as a
// RuleConflict, so AXON can tell the owner which rules disagree and which one it followed. Pure. No words are read.
import type { EngineResult, Permission } from './council.ts';

export type RuleVote = { readonly source: string; readonly state: Permission };
export type RuleConflict = {
  /** The permission AXON follows (the strictest of the votes). */
  readonly followed: Permission;
  /** Every vote, in the order given, so the owner can see who said what. */
  readonly votes: readonly RuleVote[];
};
export type TieResult = { readonly state: Permission; readonly conflict: RuleConflict | null };

const strictness: Readonly<Record<string, number>> = { ALLOW: 0, ASK: 1, NEVER: 2 };
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const validVote = (v: unknown): v is RuleVote => isRecord(v) && typeof v.source === 'string' && v.source.trim().length > 0 && typeof v.state === 'string' && Object.prototype.hasOwnProperty.call(strictness, v.state);

/** No vote at all means nobody has allowed it: NEVER (the same default CORTEX uses for an action with no permission). */
export function resolveRuleVotes(votes: readonly RuleVote[]): EngineResult<TieResult> {
  if (!Array.isArray(votes) || !votes.every(validVote)) return { ok: false, error: 'bad-input', message: 'Each rule vote needs a source and a permission (ALLOW, ASK or NEVER).' };
  if (votes.length === 0) return { ok: true, value: { state: 'NEVER', conflict: null } };
  let state: Permission = votes[0]!.state;
  for (const v of votes) if (strictness[v.state]! > strictness[state]!) state = v.state;
  const differ = votes.some((v) => v.state !== votes[0]!.state);
  return { ok: true, value: { state, conflict: differ ? { followed: state, votes: votes.map((v) => ({ source: v.source, state: v.state })) } : null } };
}

/** One owner-readable message about a clash. The rules are named by their source, never by raw objects. */
export function plainConflictNote(actionName: string, c: RuleConflict): string {
  const said = c.votes.map((v) => v.source + ' says ' + v.state).join('; ');
  return 'My rules disagree about ' + actionName + ': ' + said + '. I followed the strictest one (' + c.followed + '). Tell me which rule should win and I will keep it that way.';
}

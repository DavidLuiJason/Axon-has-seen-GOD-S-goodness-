/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * S9 part 1 (Director D84, 2026-12-01): THE SHAPE OF COUNCIL FINDINGS.
 * The Council (judgment/council.ts) returns flags. This file turns a list of flags into ONE typed set of findings that the fix cycle can count,
 * compare between rounds and record. Pure; no message text is read (a flag's seat, part, severity and next step are declared fields).
 * Same seat and part twice keeps the stronger flag, so a finding has a stable id ("seat:part") that can be matched from one round to the next.
 */
import type { EvidenceLabel, Flag, Seat, Severity } from '../judgment/council.ts';
import type { CortexEngineResult } from '../cortex/cortexTypes.ts';

export type FindingNext = Flag['next'];
export interface Finding { readonly id: string; readonly seat: Seat; readonly part: string; readonly severity: Severity; readonly next: FindingNext; readonly resolvable: boolean; readonly evidence: EvidenceLabel }
export interface FindingsSet {
  readonly items: readonly Finding[];
  readonly weight: number;
  readonly blocking: number;
  readonly highestNext: FindingNext;
  readonly mustAskOwner: boolean;
  readonly mustStop: boolean;
}
export interface RoundComparison { readonly resolved: readonly string[]; readonly introduced: readonly string[]; readonly weightBefore: number; readonly weightAfter: number; readonly gained: boolean; readonly regressed: boolean }

/** Closed weights (not user words): a blocking finding outweighs a high one, and so on. */
export const SEVERITY_WEIGHT: Readonly<Record<Severity, number>> = Object.freeze({ BLOCKING: 8, HIGH: 4, MEDIUM: 2, LOW: 1 });
const NEXT_RANK: Readonly<Record<FindingNext, number>> = Object.freeze({ PROCEED: 0, RECHECK: 1, ASK: 2, STOP: 3 });
const NEXT_BY_RANK: Readonly<Record<number, FindingNext>> = Object.freeze({ 0: 'PROCEED', 1: 'RECHECK', 2: 'ASK', 3: 'STOP' });
const SEATS: Readonly<Record<string, true>> = Object.freeze({ PURPOSE: true, METHOD: true, ADVOCATE: true, CRITIC: true, GAPS: true, OUTSIDER: true, TIME: true, FAILURE: true, OTHERS: true });
const EVIDENCE: Readonly<Record<string, true>> = Object.freeze({ OBSERVED: true, REPORTED: true, INFERRED: true, VERIFIED: true, DISPUTED: true, UNKNOWN: true });
const own = (table: object, key: unknown): boolean => typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);

const bad = <T>(message: string): CortexEngineResult<T> => ({ ok: false, error: 'bad-input', message }) as CortexEngineResult<T>;

function flagValid(value: unknown): value is Flag {
  if (typeof value !== 'object' || value === null) return false;
  const f = value as Record<string, unknown>;
  return own(SEATS, f['seat']) && typeof f['part'] === 'string' && f['part'].length > 0 && own(SEVERITY_WEIGHT, f['severity']) &&
    own(NEXT_RANK, f['next']) && typeof f['resolvable'] === 'boolean' && own(EVIDENCE, f['evidence']);
}

/** Flags in, one frozen findings set out. A bad flag refuses the whole set (never a partly read council). */
export function toFindings(flags: readonly Flag[]): CortexEngineResult<FindingsSet> {
  try {
    if (!Array.isArray(flags)) return bad('Council flags must be a list.');
    const byId = new Map<string, Finding>();
    for (const flag of flags) {
      if (!flagValid(flag)) return bad('A council flag does not match the flag contract.');
      const id = flag.seat + ':' + flag.part;
      const finding: Finding = Object.freeze({ id, seat: flag.seat, part: flag.part, severity: flag.severity, next: flag.next, resolvable: flag.resolvable, evidence: flag.evidence });
      const held = byId.get(id);
      if (held === undefined || SEVERITY_WEIGHT[finding.severity] > SEVERITY_WEIGHT[held.severity] ||
        (SEVERITY_WEIGHT[finding.severity] === SEVERITY_WEIGHT[held.severity] && NEXT_RANK[finding.next] > NEXT_RANK[held.next])) byId.set(id, finding);
    }
    const items = [...byId.values()].sort((a, b) => SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    let weight = 0; let blocking = 0; let top = 0;
    for (const item of items) {
      weight += SEVERITY_WEIGHT[item.severity];
      if (item.severity === 'BLOCKING') blocking += 1;
      if (NEXT_RANK[item.next] > top) top = NEXT_RANK[item.next];
    }
    const highestNext = NEXT_BY_RANK[top]!;
    return { ok: true, value: Object.freeze({ items: Object.freeze(items), weight, blocking, highestNext, mustAskOwner: top === 2, mustStop: top === 3 }) };
  } catch { return bad('Council findings could not be built.'); }
}

/** What changed between two rounds. Gain means the weighted open findings went DOWN; anything else is no gain (the stop rule counts it). */
export function compareRounds(before: FindingsSet, after: FindingsSet): RoundComparison {
  const was = new Set(before.items.map((i) => i.id));
  const now = new Set(after.items.map((i) => i.id));
  const resolved = [...was].filter((id) => !now.has(id)).sort();
  const introduced = [...now].filter((id) => !was.has(id)).sort();
  return Object.freeze({ resolved: Object.freeze(resolved), introduced: Object.freeze(introduced), weightBefore: before.weight, weightAfter: after.weight, gained: after.weight < before.weight, regressed: after.weight > before.weight });
}

/** The set a council that found nothing stands for. */
export const NO_FINDINGS: FindingsSet = Object.freeze({ items: Object.freeze([]) as readonly Finding[], weight: 0, blocking: 0, highestNext: 'PROCEED' as FindingNext, mustAskOwner: false, mustStop: false });

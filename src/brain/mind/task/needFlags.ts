/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * S4 (Director D57, 2026-12-01): NEED FLAGS AND THE ADAPTIVE CHECKLIST of Protocol One.
 * Protocol One's stages are RECEIVED, UNDERSTOOD, PLANNED, CHECKED, FORESEEN, ACTED, VERIFIED, REPORTED. A greeting does not need all of them and a risky
 * act needs more; the owner wants this derived from the task, not from a fixed type table. So the need flags come only from TYPED FACTS about the turn
 * (what the tool declares it can do, whether inputs are missing, how many steps), never from the words of a message, and the checklist is a pure function of those flags.
 * compareChecklist then sets the checklist against what the task record shows really happened (a skipped stage is a finding, never an error).
 * Pure. No phrases, no regular expressions, no lists of words. RECORDS AND ADVISES ONLY: nothing calls it yet, and nothing it says changes a reply.
 */
import { PHASE_ORDER, type TaskPhase, type TaskRecord } from './taskRecord.ts';

export type Risk = 'NONE' | 'LOW' | 'HIGH';

/** Typed facts about one turn. `effects` and `undo` are what the tool's schema DECLARES (kinds, not words). */
export interface TurnFacts {
  readonly hasTool: boolean;
  readonly effects: readonly string[];
  readonly undo: string;
  readonly missingInputs: number;
  readonly steps: number;
  readonly judgedNeedsCouncil: boolean;
}

export interface NeedFlags {
  readonly hasTool: boolean;
  readonly asksFirst: boolean;
  readonly writes: boolean;
  readonly reachesOut: boolean;
  readonly irreversible: boolean;
  readonly multiStep: boolean;
  readonly risk: Risk;
}

/** Declared effects that change something beyond showing a result. */
const CHANGING: Readonly<Record<string, true>> = Object.freeze({ 'writes-file': true, 'stores-note': true, 'changes-setting': true, deletes: true, sends: true, spends: true });
/** Declared effects that reach outside the device or the owner's own space. */
const REACHING: Readonly<Record<string, true>> = Object.freeze({ sends: true, spends: true, 'uses-network': true, 'uses-camera': true, 'uses-microphone': true });
/** Declared effects that cannot be taken back by their nature. */
const FINAL: Readonly<Record<string, true>> = Object.freeze({ sends: true, spends: true, deletes: true });

const has = (table: Readonly<Record<string, true>>, key: string): boolean => Object.prototype.hasOwnProperty.call(table, key);

export function buildNeedFlags(facts: TurnFacts): NeedFlags {
  const writes = facts.effects.some((e) => has(CHANGING, e));
  const reachesOut = facts.effects.some((e) => has(REACHING, e));
  const irreversible = facts.effects.some((e) => has(FINAL, e)) || facts.undo === 'irreversible';
  const risk: Risk = irreversible || (writes && reachesOut) ? 'HIGH' : writes || reachesOut || facts.judgedNeedsCouncil ? 'LOW' : 'NONE';
  return Object.freeze({
    hasTool: facts.hasTool,
    asksFirst: facts.hasTool && facts.missingInputs > 0,
    writes,
    reachesOut,
    irreversible,
    multiStep: facts.steps > 1,
    risk,
  });
}

/** Which stages this turn needs. A record of phase to needed, in the fixed order of PHASE_ORDER (STOPPED is never "needed": it can happen from anywhere). */
export type Checklist = Readonly<Record<TaskPhase, boolean>>;

export function buildChecklist(flags: NeedFlags): Checklist {
  const need: Record<TaskPhase, boolean> = { RECEIVED: true, UNDERSTOOD: false, PLANNED: false, CHECKED: false, FORESEEN: false, ACTED: false, VERIFIED: false, REPORTED: true, STOPPED: false };
  if (!flags.hasTool) return Object.freeze(need); // a plain answer: received and reported, nothing more
  need.UNDERSTOOD = true;
  if (flags.asksFirst) return Object.freeze(need); // the turn is a question back to the owner: no action, nothing to verify
  need.ACTED = true;
  need.VERIFIED = true;
  if (flags.risk !== 'NONE' || flags.multiStep) { need.PLANNED = true; need.CHECKED = true; }
  if (flags.risk === 'HIGH' || flags.irreversible || flags.multiStep) need.FORESEEN = true;
  return Object.freeze(need);
}

export type Verdict = 'AS_PLANNED' | 'STAGES_MISSING' | 'EXTRA_STAGES' | 'BOTH' | 'STOPPED_EARLY';
export interface ChecklistComparison {
  readonly required: readonly TaskPhase[];
  readonly reached: readonly TaskPhase[];
  readonly missing: readonly TaskPhase[];
  readonly extra: readonly TaskPhase[];
  readonly verdict: Verdict;
}

/** Sets the checklist against the record. A STOPPED task is reported as stopped early; it is not blamed for stages it never reached. */
export function compareChecklist(checklist: Checklist, record: TaskRecord): ChecklistComparison {
  const phases = (Object.keys(PHASE_ORDER) as TaskPhase[]).filter((p) => p !== 'STOPPED').sort((a, b) => PHASE_ORDER[a] - PHASE_ORDER[b]);
  const seen = new Set<TaskPhase>(record.events.map((e) => e.phase));
  const required = phases.filter((p) => checklist[p]);
  const reached = phases.filter((p) => seen.has(p));
  const missing = required.filter((p) => !seen.has(p));
  const extra = reached.filter((p) => !checklist[p]);
  const verdict: Verdict = record.status === 'STOPPED' ? 'STOPPED_EARLY' : missing.length > 0 && extra.length > 0 ? 'BOTH' : missing.length > 0 ? 'STAGES_MISSING' : extra.length > 0 ? 'EXTRA_STAGES' : 'AS_PLANNED';
  return Object.freeze({ required, reached, missing, extra, verdict });
}

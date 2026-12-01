/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * S9 part 3 (Director D84, 2026-12-01): THE FIX CYCLE WITH A COUNTER AND A STOP.
 * After a step ran and was checked, this decides what happens next: DONE, FIX again, RECHECK, WAIT, ASK the owner or STOP. It counts rounds, failed checks
 * ("strikes") and rounds without gain, and it always stops. It follows the roadmap: a cycle stops at success, a budget, two rounds without gain, two strikes,
 * a round limit or an owner decision (7E DEEP DIVE; FL4 Two-Strike), keeps ONE round per cycle (7E Anti-loop) and turns an unresolved split into ONE owner question.
 * The strike rule matches cortex/verifyRecover.ts exactly (a failed check when two strikes are already held stops; so at most three attempts), and the
 * fix-round limit defaults to 2 for the same reason. Pure: it reads typed findings (councilFindings.ts), a typed verification record (verificationRecord.ts)
 * and a typed resource decision (governor/resourceGovernor.ts). It runs nothing and reads no text. Rounds are recorded as events at the VERIFIED phase,
 * because a task record never goes back to an earlier phase.
 * Precedence (the strictest first): owner decision pending, council STOP, verified success (an open council question still goes to the owner), resources,
 * council question, step budget, round limit, no-gain, strikes, then FIX or RECHECK. Verified success is never blocked by a resource limit.
 */
import type { CortexEngineResult } from '../cortex/cortexTypes.ts';
import type { FindingsSet } from './councilFindings.ts';
import type { VerificationRecord } from './verificationRecord.ts';
import type { GovernorAction } from '../governor/resourceGovernor.ts';
import { appendEvent, type TaskRecord } from './taskRecord.ts';

export type CycleAction = 'DONE' | 'FIX' | 'RECHECK' | 'WAIT' | 'ASK_OWNER' | 'STOP';
export interface CycleState { readonly round: number; readonly maxRounds: number; readonly strikes: number; readonly cyclesWithoutGain: number; readonly lastScore: number | null; readonly stepBudget: number }
export interface CycleObservation { readonly findings: FindingsSet; readonly verification: VerificationRecord | null; readonly ownerDecisionPending: boolean; readonly resource: GovernorAction }
export interface CycleDecision { readonly action: CycleAction; readonly reasonCode: string; readonly light: boolean; readonly score: number; readonly gained: boolean | null; readonly state: CycleState }

export const DEFAULT_MAX_ROUNDS = 2;
export const MAX_STRIKES = 2;
export const NO_GAIN_LIMIT = 2;
/** Each clause that is not verified counts as much as one high finding, so a fix that verifies a clause is a gain even if the council is silent. */
export const UNVERIFIED_CLAUSE_WEIGHT = 4;

const RESOURCE_ACTIONS: Readonly<Record<string, true>> = Object.freeze({ GO: true, GO_LIGHT: true, WAIT: true, ASK_OWNER: true, STOP: true });
const bad = <T>(message: string): CortexEngineResult<T> => ({ ok: false, error: 'bad-input', message }) as CortexEngineResult<T>;
const whole = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;

export function startFixCycle(stepBudget: number, maxRounds: number = DEFAULT_MAX_ROUNDS): CortexEngineResult<CycleState> {
  if (!whole(stepBudget, 0, 1000) || !whole(maxRounds, 0, 10)) return bad('A fix cycle needs a whole step budget (0 to 1000) and a round limit (0 to 10).');
  return { ok: true, value: Object.freeze({ round: 0, maxRounds, strikes: 0, cyclesWithoutGain: 0, lastScore: null, stepBudget }) };
}

/** One number for "how much is still wrong": weighted open findings plus unverified clauses. Lower is better. */
export function scoreOf(findings: FindingsSet, verification: VerificationRecord | null): number {
  return findings.weight + (verification === null ? 0 : verification.unverifiedCount * UNVERIFIED_CLAUSE_WEIGHT);
}

function stateValid(s: unknown): s is CycleState {
  if (typeof s !== 'object' || s === null) return false;
  const c = s as Record<string, unknown>;
  return whole(c['round'], 0, 1000) && whole(c['maxRounds'], 0, 10) && whole(c['strikes'], 0, MAX_STRIKES) && whole(c['cyclesWithoutGain'], 0, 1000) &&
    (c['lastScore'] === null || (typeof c['lastScore'] === 'number' && Number.isFinite(c['lastScore']))) && whole(c['stepBudget'], 0, 1000);
}
function observationValid(o: unknown): o is CycleObservation {
  if (typeof o !== 'object' || o === null) return false;
  const c = o as Record<string, unknown>;
  const f = c['findings'] as Record<string, unknown> | null;
  return typeof f === 'object' && f !== null && typeof f['weight'] === 'number' && typeof f['mustAskOwner'] === 'boolean' && typeof f['mustStop'] === 'boolean' && Array.isArray(f['items']) &&
    (c['verification'] === null || (typeof c['verification'] === 'object' && typeof (c['verification'] as Record<string, unknown>)['overall'] === 'string')) &&
    typeof c['ownerDecisionPending'] === 'boolean' && typeof c['resource'] === 'string' && Object.prototype.hasOwnProperty.call(RESOURCE_ACTIONS, c['resource']);
}

/** Decide the next move. The state never goes backwards and the counters never exceed their limits, so the loop always ends. */
export function decideNext(state: CycleState, observation: CycleObservation): CortexEngineResult<CycleDecision> {
  try {
    if (!stateValid(state)) return bad('The fix cycle state is not valid.');
    if (!observationValid(observation)) return bad('The fix cycle observation is not valid.');
    const { findings, verification } = observation;
    const score = scoreOf(findings, verification);
    const gained = state.lastScore === null ? null : score < state.lastScore;
    const cyclesWithoutGain = gained === null ? 0 : gained ? 0 : Math.min(1000, state.cyclesWithoutGain + 1);
    const failed = verification !== null && verification.overall === 'FAILED';
    const strikes = failed ? Math.min(MAX_STRIKES, state.strikes + 1) : state.strikes;
    const base: CycleState = { ...state, lastScore: score, cyclesWithoutGain, strikes };
    const out = (action: CycleAction, reasonCode: string, next: Partial<CycleState> = {}, light = false): CortexEngineResult<CycleDecision> =>
      ({ ok: true, value: Object.freeze({ action, reasonCode, light, score, gained, state: Object.freeze({ ...base, ...next }) }) });

    if (observation.ownerDecisionPending) return out('ASK_OWNER', 'OWNER_DECISION_PENDING');
    const passed = verification !== null && verification.mayClaimSuccess && verification.overall === 'PASSED';
    if (findings.mustStop) return out('STOP', 'COUNCIL_STOP');
    if (passed && findings.mustAskOwner) return out('ASK_OWNER', 'CHECK_PASSED_COUNCIL_WANTS_OWNER');
    if (passed) return out('DONE', findings.weight === 0 ? 'VERIFIED_SUCCESS' : 'VERIFIED_SUCCESS_WITH_OPEN_NOTES');
    if (observation.resource === 'STOP') return out('STOP', 'RESOURCES_BLOCKED');
    if (observation.resource === 'ASK_OWNER') return out('ASK_OWNER', 'RESOURCES_NEED_OWNER');
    if (observation.resource === 'WAIT') return out('WAIT', 'RESOURCES_WAIT', { lastScore: state.lastScore, cyclesWithoutGain: state.cyclesWithoutGain, strikes: state.strikes });
    if (findings.mustAskOwner) return out('ASK_OWNER', 'COUNCIL_WANTS_OWNER');
    if (state.stepBudget <= 0) return out('STOP', 'STEP_BUDGET_EXHAUSTED');
    if (state.round >= state.maxRounds) return out('STOP', 'ROUND_LIMIT');
    if (cyclesWithoutGain >= NO_GAIN_LIMIT) return out('STOP', 'TWO_CYCLES_WITHOUT_GAIN');
    if (failed && state.strikes >= MAX_STRIKES) return out('STOP', 'TWO_STRIKES');
    const light = observation.resource === 'GO_LIGHT';
    const next = { round: state.round + 1, stepBudget: state.stepBudget - 1 };
    const onlyRecheck = !failed && findings.highestNext === 'RECHECK' && (verification === null || verification.overall !== 'FAILED');
    return onlyRecheck ? out('RECHECK', 'COUNCIL_RECHECK', next, light) : out('FIX', failed ? 'CHECK_FAILED_FIX' : 'OPEN_FINDINGS_FIX', next, light);
  } catch { return bad('The fix cycle could not decide.'); }
}

/** Write one decision into the task record at the VERIFIED phase (STOP closes the record with the reason as its code). */
export function recordDecision(task: TaskRecord, decision: CycleDecision): CortexEngineResult<TaskRecord> {
  const ref = 'round=' + decision.state.round + ';score=' + decision.score + ';strikes=' + decision.state.strikes + ';nogain=' + decision.state.cyclesWithoutGain;
  if (decision.action === 'STOP') return appendEvent(task, { phase: 'STOPPED', code: 'STOP_' + decision.reasonCode, ref, evidence: 'INFERRED' });
  return appendEvent(task, { phase: 'VERIFIED', code: 'CYCLE_' + decision.action, ref: decision.reasonCode + ';' + ref, evidence: 'INFERRED' });
}

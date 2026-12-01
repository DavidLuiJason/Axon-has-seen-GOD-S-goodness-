/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * S10 (Director D84, 2026-12-01): THE RESOURCE GOVERNOR HOOK.
 * Question it answers before a step runs: given what the budget view says about the phone, the task, the account and the builder, may this step GO,
 * go LIGHT (optional parts skipped), WAIT, need the owner, or STOP? The budget view (src/budget/budgetView.ts) already reports AVAILABLE, CONSTRAINED,
 * BLOCKED or UNKNOWN per domain; this file is the decision on top of it. Pure: the budget source is injected, nothing here reads a clock, a disk or text.
 * Rules (closed, in this order; the strictest domain decides):
 *  1. A step that VERIFIES is never starved by an optional step: only BLOCKED stops it, and then the answer is STOP (no success may be claimed unchecked).
 *  2. An OPTIONAL step (a second council round, look-ahead, an extra recheck) runs only on AVAILABLE; otherwise it is skipped (GO_LIGHT means: do the required part only).
 *  3. A WORK step: BLOCKED stops (or waits when it can wait); CONSTRAINED goes light, or asks the owner when the step costs the owner something;
 *     UNKNOWN reads as unknown, never as available: a step with effects or a cost to the owner asks, a step with neither goes.
 * Metadata is not security: this never grants permission; the Charter and the broker still decide at execution.
 */
import type { CortexEngineResult } from '../cortex/cortexTypes.ts';

export type BudgetOutcomeName = 'AVAILABLE' | 'CONSTRAINED' | 'BLOCKED' | 'UNKNOWN';
export type GovernorDomain = 'DEVICE' | 'TASK' | 'ACCOUNT' | 'BUILDER';
export type StepClass = 'READ' | 'WORK' | 'VERIFY' | 'OPTIONAL';
export type GovernorAction = 'GO' | 'GO_LIGHT' | 'WAIT' | 'ASK_OWNER' | 'STOP';
export interface GovernedStep { readonly id: string; readonly stepClass: StepClass; readonly hasEffects: boolean; readonly canWait: boolean; readonly costsOwner: boolean; readonly domains: readonly GovernorDomain[] }
export interface DomainReading { readonly domain: GovernorDomain; readonly outcome: BudgetOutcomeName; readonly ownerCost: boolean }
export interface GovernorDecision { readonly action: GovernorAction; readonly reasonCode: string; readonly strictest: BudgetOutcomeName; readonly readings: readonly DomainReading[] }
/** The injected source: for one domain and one step, the budget view result (the same shape budgetView returns), or anything else when unreadable. */
export type BudgetSource = (domain: GovernorDomain, step: GovernedStep) => unknown;

const RANK: Readonly<Record<BudgetOutcomeName, number>> = Object.freeze({ AVAILABLE: 0, UNKNOWN: 1, CONSTRAINED: 2, BLOCKED: 3 });
const NAME_BY_RANK: Readonly<Record<number, BudgetOutcomeName>> = Object.freeze({ 0: 'AVAILABLE', 1: 'UNKNOWN', 2: 'CONSTRAINED', 3: 'BLOCKED' });
const CLASSES: Readonly<Record<string, true>> = Object.freeze({ READ: true, WORK: true, VERIFY: true, OPTIONAL: true });
const DOMAINS: Readonly<Record<string, true>> = Object.freeze({ DEVICE: true, TASK: true, ACCOUNT: true, BUILDER: true });
const own = (table: object, key: unknown): boolean => typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
const bad = <T>(message: string): CortexEngineResult<T> => ({ ok: false, error: 'bad-input', message }) as CortexEngineResult<T>;

/** Read one budget-view result. Anything that is not a well-formed success reads as UNKNOWN, never as AVAILABLE. */
export function readBudgetResult(domain: GovernorDomain, result: unknown): DomainReading {
  const unknown: DomainReading = Object.freeze({ domain, outcome: 'UNKNOWN', ownerCost: false });
  try {
    if (typeof result !== 'object' || result === null) return unknown;
    const r = result as Record<string, unknown>;
    if (r['ok'] !== true || typeof r['value'] !== 'object' || r['value'] === null) return unknown;
    const v = r['value'] as Record<string, unknown>;
    if (!own(RANK, v['outcome'])) return unknown;
    return Object.freeze({ domain, outcome: v['outcome'] as BudgetOutcomeName, ownerCost: v['ownerCost'] === true });
  } catch { return unknown; }
}

function stepValid(step: unknown): step is GovernedStep {
  if (typeof step !== 'object' || step === null) return false;
  const s = step as Record<string, unknown>;
  return typeof s['id'] === 'string' && s['id'].length > 0 && own(CLASSES, s['stepClass']) && typeof s['hasEffects'] === 'boolean' && typeof s['canWait'] === 'boolean' &&
    typeof s['costsOwner'] === 'boolean' && Array.isArray(s['domains']) && s['domains'].length > 0 && s['domains'].every((d) => own(DOMAINS, d));
}

/** Decide one step. A source that throws, or an unreadable budget, reads as UNKNOWN for that domain; the governor itself never throws. */
export function governStep(step: GovernedStep, source: BudgetSource): CortexEngineResult<GovernorDecision> {
  try {
    if (!stepValid(step)) return bad('A governed step needs an id, a class, its effects, its wait and owner-cost flags and at least one domain.');
    const readings: DomainReading[] = [];
    for (const domain of [...new Set(step.domains)].sort()) {
      let result: unknown;
      try { result = source(domain, step); } catch { result = undefined; }
      readings.push(readBudgetResult(domain, result));
    }
    let top = 0; let ownerCost = step.costsOwner;
    for (const r of readings) { if (RANK[r.outcome] > top) top = RANK[r.outcome]; if (r.ownerCost) ownerCost = true; }
    const strictest = NAME_BY_RANK[top]!;
    const make = (action: GovernorAction, reasonCode: string): CortexEngineResult<GovernorDecision> =>
      ({ ok: true, value: Object.freeze({ action, reasonCode, strictest, readings: Object.freeze(readings) }) });
    if (step.stepClass === 'VERIFY') return strictest === 'BLOCKED' ? make('STOP', 'VERIFY_BLOCKED_NO_CLAIM') : make('GO', 'VERIFY_PROTECTED');
    if (step.stepClass === 'OPTIONAL') return strictest === 'AVAILABLE' ? make('GO', 'OPTIONAL_AVAILABLE') : make('GO_LIGHT', 'OPTIONAL_SKIPPED_' + strictest);
    if (strictest === 'AVAILABLE') return make('GO', 'AVAILABLE');
    if (strictest === 'BLOCKED') return step.canWait ? make('WAIT', 'BLOCKED_CAN_WAIT') : make('STOP', 'BLOCKED');
    if (strictest === 'CONSTRAINED') return ownerCost ? make('ASK_OWNER', 'CONSTRAINED_OWNER_COST') : make('GO_LIGHT', 'CONSTRAINED');
    // UNKNOWN: never read as available. A step with no effects and no cost to the owner goes (and says it went on no figure); one with effects or a cost asks.
    return !step.hasEffects && !ownerCost ? make('GO', 'UNKNOWN_NO_EFFECTS') : make('ASK_OWNER', 'UNKNOWN_NEEDS_OWNER');
  } catch { return bad('The resource governor could not decide.'); }
}

/** The hook: a governor bound to one injected source. The orchestrator (or any caller) passes steps in; nothing is stored. */
export function createResourceGovernor(source: BudgetSource): { readonly check: (step: GovernedStep) => CortexEngineResult<GovernorDecision> } {
  return Object.freeze({ check: (step: GovernedStep) => governStep(step, source) });
}

/** Wrap the real budget view (or any function of the same shape) as a source: the caller supplies the budget state per domain. */
export function budgetSourceFrom(view: (input: unknown) => unknown, stateOf: (domain: GovernorDomain) => unknown, requestOf: (step: GovernedStep, domain: GovernorDomain) => unknown): BudgetSource {
  return (domain, step) => view({ domain, state: stateOf(domain), request: requestOf(step, domain) });
}

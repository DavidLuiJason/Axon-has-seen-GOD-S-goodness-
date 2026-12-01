/** S10 (D84, 2026-12-01): the resource governor. Real budget view results (src/budget/budgetView.ts) decide whether a step goes, goes light, waits, asks or stops. */
import { budgetView } from '../src/budget/budgetView.ts';
import { governStep, createResourceGovernor, readBudgetResult, budgetSourceFrom, type GovernedStep, type GovernorDomain, type StepClass, type BudgetSource } from '../src/brain/mind/governor/resourceGovernor.ts';
import { startFixCycle, decideNext } from '../src/brain/mind/task/fixCycle.ts';
import { NO_FINDINGS } from '../src/brain/mind/task/councilFindings.ts';

let n = 0;
function check(ok: unknown, label: string): void { n++; if (!ok) throw new Error('FAIL: ' + label); }
const step = (over: Partial<GovernedStep> = {}): GovernedStep => ({ id: 's', stepClass: 'WORK', hasEffects: false, canWait: false, costsOwner: false, domains: ['TASK'], ...over });
const must = <T>(r: { ok: true; value: T } | { ok: false; error: string; message: string }, label: string): T => { check(r.ok, label); return (r as { ok: true; value: T }).value; };
const view = (outcome: string, ownerCost = false) => ({ ok: true, value: { domain: 'TASK', outcome, reasons: [], basis: [], ownerCost } });
const always = (outcome: string, ownerCost = false): BudgetSource => () => view(outcome, ownerCost);
const act = (s: GovernedStep, src: BudgetSource) => must(governStep(s, src), 'governed').action;
const reason = (s: GovernedStep, src: BudgetSource) => must(governStep(s, src), 'governed').reasonCode;

// ---- reading a budget result: only a well-formed success counts
check(readBudgetResult('TASK', view('AVAILABLE')).outcome === 'AVAILABLE', 'R1 an available view reads as available');
check(readBudgetResult('TASK', { ok: false, error: 'x', message: 'y' }).outcome === 'UNKNOWN', 'R2 a failed view reads as UNKNOWN');
check(readBudgetResult('TASK', null).outcome === 'UNKNOWN' && readBudgetResult('TASK', 'AVAILABLE').outcome === 'UNKNOWN' && readBudgetResult('TASK', undefined).outcome === 'UNKNOWN', 'R3 junk reads as UNKNOWN, never available');
check(readBudgetResult('TASK', view('FREE')).outcome === 'UNKNOWN' && readBudgetResult('TASK', { ok: true, value: null }).outcome === 'UNKNOWN', 'R4 an outcome outside the contract reads as UNKNOWN');
check(readBudgetResult('TASK', { ok: false, value: { outcome: 'AVAILABLE', ownerCost: false } }).outcome === 'UNKNOWN', 'R4b a failed view that still carries an available value reads as UNKNOWN');
check(readBudgetResult('TASK', view('CONSTRAINED', true)).ownerCost === true && readBudgetResult('TASK', view('CONSTRAINED')).ownerCost === false, 'R5 the owner-cost flag is carried');

// ---- WORK steps
check(act(step(), always('AVAILABLE')) === 'GO', 'W1 available: go');
check(act(step(), always('CONSTRAINED')) === 'GO_LIGHT', 'W2 constrained: go light');
check(act(step(), always('CONSTRAINED', true)) === 'ASK_OWNER' && reason(step(), always('CONSTRAINED', true)) === 'CONSTRAINED_OWNER_COST', 'W3 constrained and it costs the owner: ask');
check(act(step({ costsOwner: true }), always('CONSTRAINED')) === 'ASK_OWNER', 'W4 a step that declares an owner cost asks when constrained');
check(act(step(), always('BLOCKED')) === 'STOP' && act(step({ canWait: true }), always('BLOCKED')) === 'WAIT', 'W5 blocked: stop, or wait when the step can wait');
check(act(step(), always('UNKNOWN')) === 'GO' && reason(step(), always('UNKNOWN')) === 'UNKNOWN_NO_EFFECTS', 'W6 unknown with no effects: go, and it says it went on no figure');
check(act(step({ hasEffects: true }), always('UNKNOWN')) === 'ASK_OWNER', 'W7 unknown with effects: ask (unknown is never read as available)');
check(act(step(), always('UNKNOWN', true)) === 'ASK_OWNER', 'W8 unknown and it costs the owner: ask');
check(act(step({ stepClass: 'READ' }), always('AVAILABLE')) === 'GO', 'W9 a read goes when available');

// ---- OPTIONAL and VERIFY steps
const optional = (over: Partial<GovernedStep> = {}) => step({ stepClass: 'OPTIONAL', ...over });
check(act(optional(), always('AVAILABLE')) === 'GO' && act(optional(), always('CONSTRAINED')) === 'GO_LIGHT' && act(optional(), always('UNKNOWN')) === 'GO_LIGHT' && act(optional(), always('BLOCKED')) === 'GO_LIGHT', 'O1 an optional step runs only when available; otherwise it is skipped');
check(reason(optional(), always('BLOCKED')) === 'OPTIONAL_SKIPPED_BLOCKED', 'O2 the skip names the reason');
const verifyStep = (over: Partial<GovernedStep> = {}) => step({ stepClass: 'VERIFY', ...over });
check(act(verifyStep(), always('AVAILABLE')) === 'GO' && act(verifyStep(), always('CONSTRAINED')) === 'GO' && act(verifyStep(), always('UNKNOWN')) === 'GO', 'V1 a verifying step is protected unless blocked');
check(act(verifyStep(), always('BLOCKED')) === 'STOP' && reason(verifyStep(), always('BLOCKED')) === 'VERIFY_BLOCKED_NO_CLAIM', 'V2 a blocked verifying step stops, and no success may be claimed unchecked');

// ---- the strictest domain decides; a throwing or junk source is UNKNOWN
const mixed: BudgetSource = (d: GovernorDomain) => view(d === 'DEVICE' ? 'AVAILABLE' : d === 'TASK' ? 'CONSTRAINED' : d === 'ACCOUNT' ? 'BLOCKED' : 'AVAILABLE');
const d4 = must(governStep(step({ domains: ['BUILDER', 'ACCOUNT', 'DEVICE', 'TASK'] }), mixed), 'D1');
check(d4.strictest === 'BLOCKED' && d4.action === 'STOP' && d4.readings.length === 4 && d4.readings[0]!.domain === 'ACCOUNT', 'D1 four domains: the strictest decides, readings are sorted by domain');
check(must(governStep(step({ domains: ['TASK', 'TASK', 'TASK'] }), always('AVAILABLE')), 'D2').readings.length === 1, 'D2 a domain listed twice is read once');
check(act(step({ hasEffects: true }), () => { throw new Error('boom'); }) === 'ASK_OWNER', 'D3 a source that throws reads as UNKNOWN for that domain');
check(act(step({ domains: ['TASK', 'DEVICE'] }), (d) => d === 'DEVICE' ? view('CONSTRAINED') : view('AVAILABLE')) === 'GO_LIGHT', 'D4 one constrained domain makes the step light');
check(must(governStep(step({ domains: ['TASK', 'DEVICE'] }), (d) => d === 'DEVICE' ? view('AVAILABLE', true) : view('AVAILABLE')), 'D5').action === 'GO', 'D5 an owner cost on an available budget changes nothing');
check(act(step({ domains: ['TASK', 'DEVICE'] }), (d) => d === 'DEVICE' ? view('CONSTRAINED', true) : view('AVAILABLE')) === 'ASK_OWNER', 'D6 an owner cost from any domain makes a constrained step ask');

// ---- refusals
check(!governStep(null as never, always('AVAILABLE')).ok && !governStep(step({ domains: [] }), always('AVAILABLE')).ok && !governStep(step({ id: '' }), always('AVAILABLE')).ok, 'X1 a bad step is refused');
check(!governStep(step({ stepClass: 'LOUD' as StepClass }), always('AVAILABLE')).ok && !governStep(step({ domains: ['MOON' as never] }), always('AVAILABLE')).ok && !governStep(step({ canWait: 'yes' as never }), always('AVAILABLE')).ok, 'X2 a bad class, domain or flag is refused');
check(Object.isFrozen(must(governStep(step(), always('AVAILABLE')), 'X3')), 'X3 the decision is frozen');

// ---- the hook, on the REAL budget view
const state = (used: number, samples: number) => ({ capacity: { steps: 100 }, verificationReserve: {}, used: { steps: used }, observed: [], samples: { steps: samples }, reservations: [] });
const states: Record<string, unknown> = { TASK: state(0, 5), DEVICE: state(0, 5), ACCOUNT: state(0, 5), BUILDER: state(0, 5) };
const source = budgetSourceFrom(budgetView as (i: unknown) => unknown, (d) => states[d], () => ({ steps: 10 }));
const gov = createResourceGovernor(source);
check(must(gov.check(step()), 'H1').action === 'GO' && must(gov.check(step()), 'H1').strictest === 'AVAILABLE', 'H1 the real budget view says available: go');
states['TASK'] = state(75, 5);
check(must(gov.check(step()), 'H2').action === 'GO_LIGHT' && must(gov.check(step()), 'H2').strictest === 'CONSTRAINED', 'H2 the real view says constrained (margin under 20%): go light');
states['TASK'] = state(95, 5);
check(must(gov.check(step()), 'H3').action === 'STOP' && must(gov.check(step({ canWait: true })), 'H3').action === 'WAIT', 'H3 the real view says blocked (over budget): stop, or wait');
states['TASK'] = state(0, 0);
const unk = budgetSourceFrom(budgetView as (i: unknown) => unknown, (d) => states[d], () => ({ steps: 50 }));
check(must(createResourceGovernor(unk).check(step({ hasEffects: true })), 'H4').strictest === 'UNKNOWN' && must(createResourceGovernor(unk).check(step({ hasEffects: true })), 'H4').action === 'ASK_OWNER', 'H4 no samples and a big request: the real view says unknown, a step with effects asks');
states['TASK'] = 'not a state';
check(must(gov.check(step({ hasEffects: true })), 'H5').action === 'ASK_OWNER', 'H5 a broken budget state reads as unknown, never available');

// ---- the hook feeds the fix cycle
states['TASK'] = state(95, 5);
const cycle = must(startFixCycle(5, 2), 'F1');
const blockedDecision = must(gov.check(step()), 'F1');
const next = must(decideNext(cycle, { findings: NO_FINDINGS, verification: null, ownerDecisionPending: false, resource: blockedDecision.action }), 'F1');
check(next.action === 'STOP' && next.reasonCode === 'RESOURCES_BLOCKED', 'F1 a blocked budget stops the fix cycle through the governor decision');
console.log('resourceGovernorS10: ' + n + ' checks; 0 failed');

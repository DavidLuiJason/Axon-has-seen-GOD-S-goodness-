/** S9 (D84, 2026-12-01): council findings, verification record and the fix cycle with a counter and a stop. Real council and verifier outputs feed it. */
import { reviewProposal, type Flag, type Proposal } from '../src/brain/mind/judgment/council.ts';
import { verifyOutcome } from '../src/brain/mind/verify/verify.ts';
import { toFindings, compareRounds, NO_FINDINGS, SEVERITY_WEIGHT, type FindingsSet } from '../src/brain/mind/task/councilFindings.ts';
import { buildVerificationRecord, recordVerification, recordEvidence, clauseLine, type VerificationRecord } from '../src/brain/mind/task/verificationRecord.ts';
import { startFixCycle, decideNext, scoreOf, recordDecision, type CycleState, type CycleObservation, type CycleDecision } from '../src/brain/mind/task/fixCycle.ts';
import { createTaskRecord, type TaskRecord } from '../src/brain/mind/task/taskRecord.ts';
import type { VerifyReport } from '../src/brain/mind/verify/verify.ts';

let n = 0;
function check(ok: unknown, label: string): void { n++; if (!ok) throw new Error('FAIL: ' + label); }
const flag = (seat: Flag['seat'], part: string, severity: Flag['severity'], next: Flag['next']): Flag => ({ seat, concern: 'c', part, reason: 'r', severity, evidence: 'INFERRED', unknown: '', resolvable: true, next });
const proposal = (over: Partial<Proposal> = {}): Proposal => ({ id: 'p', actionKind: 'READ', reversible: true, affectsOthers: false, interpretation: 'HIGH', evidence: 'VERIFIED', permission: 'ALLOW',
  departsFromStatedGoal: false, missingInputs: [], undefinedTerms: [], dependenciesMet: true, costOfDoingNothing: 'NONE', ...over });
const must = <T>(r: { ok: true; value: T } | { ok: false; error: string; message: string }, label: string): T => { check(r.ok, label); return (r as { ok: true; value: T }).value; };
const verify = (outputs: string[], recheck: string[]): VerifyReport => must(verifyOutcome({ clauses: outputs.map((_, i) => ({ id: 'c' + (i + 1), required: true })),
  steps: outputs.map((o, i) => ({ clauseId: 'c' + (i + 1), toolId: 't', assumption: 'a' + i, reported: 'success' as const, output: o, check: { kind: 'RECOMPUTE' as const, value: recheck[i]! } })), priorFailedAssumptions: [] }), 'verify ran');
const record = (r: VerifyReport): VerificationRecord => must(buildVerificationRecord(r), 'record built');

// ---- findings
const clean = must(toFindings([]), 'F1');
check(clean.items.length === 0 && clean.weight === 0 && clean.highestNext === 'PROCEED' && !clean.mustAskOwner && !clean.mustStop, 'F1 no flags is an empty set');
check(JSON.stringify(clean) === JSON.stringify(NO_FINDINGS), 'F2 the empty set equals NO_FINDINGS');
const realFlags = must(reviewProposal(proposal({ actionKind: 'SEND', reversible: false, affectsOthers: true, permission: 'ASK' })), 'F3 council ran');
const real = must(toFindings(realFlags), 'F3');
check(real.blocking >= 1 && real.items[0]!.severity === 'BLOCKING' && real.items[0]!.seat === 'FAILURE', 'F3 the irreversible send that harms others is the first, BLOCKING finding');
check(real.weight === realFlags.reduce((w, f) => w + SEVERITY_WEIGHT[f.severity], 0), 'F4 weight is the sum of the severity weights');
check(real.mustAskOwner && !real.mustStop && real.highestNext === 'ASK', 'F5 the strictest next step is ASK, so the owner is asked');
const dup = must(toFindings([flag('CRITIC', 'evidence', 'MEDIUM', 'RECHECK'), flag('CRITIC', 'evidence', 'HIGH', 'ASK'), flag('CRITIC', 'evidence', 'LOW', 'PROCEED')]), 'F6');
check(dup.items.length === 1 && dup.items[0]!.severity === 'HIGH' && dup.items[0]!.next === 'ASK', 'F6 the same seat and part twice keeps the stronger flag');
check(must(toFindings([flag('GAPS', 'x', 'LOW', 'STOP')]), 'F7').mustStop, 'F7 a STOP next step sets mustStop');
check(!toFindings([{ ...flag('GAPS', 'x', 'LOW', 'ASK'), seat: 'NOBODY' as never }]).ok, 'F8 an unknown seat refuses the whole set');
check(!toFindings([flag('GAPS', 'x', 'LOW', 'ASK'), { ...flag('GAPS', 'y', 'LOW', 'ASK'), severity: 'HUGE' as never }]).ok, 'F9 one bad flag refuses the set (no half-read council)');
check(!toFindings(null as never).ok && !toFindings([null as never]).ok && !toFindings([{ seat: 'GAPS' } as never]).ok, 'F10 not a list, a null flag, a thin flag all refuse');
check(Object.isFrozen(real) && Object.isFrozen(real.items) && Object.isFrozen(real.items[0]), 'F11 results are frozen');
const a = must(toFindings([flag('CRITIC', 'evidence', 'HIGH', 'ASK'), flag('GAPS', 'missing-inputs', 'HIGH', 'ASK')]), 'F12');
const b = must(toFindings([flag('CRITIC', 'evidence', 'LOW', 'RECHECK'), flag('METHOD', 'dependencies', 'MEDIUM', 'RECHECK')]), 'F12');
const cmp = compareRounds(a, b);
check(cmp.resolved.join() === 'GAPS:missing-inputs' && cmp.introduced.join() === 'METHOD:dependencies' && cmp.weightBefore === 8 && cmp.weightAfter === 3 && cmp.gained && !cmp.regressed, 'F12 a round that lowers the weight is a gain; resolved and introduced ids are listed');
check(!compareRounds(a, a).gained && !compareRounds(a, a).regressed, 'F13 the same set is neither gain nor regression');
check(compareRounds(b, a).regressed && !compareRounds(b, a).gained, 'F14 a heavier set is a regression');

// ---- verification record
const pass = record(verify(['5'], ['5']));
check(pass.overall === 'PASSED' && pass.mayClaimSuccess && pass.unverifiedCount === 0 && pass.recovery === null && clauseLine(pass) === 'c1=VERIFIED', 'V1 a passed check is a passed record');
const fail = record(verify(['5', '7'], ['6', '7']));
check(fail.overall === 'FAILED' && !fail.mayClaimSuccess && fail.unverifiedCount === 1 && clauseLine(fail) === 'c1=MISMATCH,c2=VERIFIED', 'V2 a mismatch is a failed record that may not claim success');
check(!buildVerificationRecord({ overall: 'FAILED', mayClaimSuccess: true, nextAction: 'CONTINUE', clauses: [] } as never).ok, 'V3 a report that claims success without passing is refused');
check(!buildVerificationRecord(null as never).ok && !buildVerificationRecord({} as never).ok, 'V4 junk is refused');
check(recordEvidence('VERIFIED') === 'OBSERVED' && recordEvidence('OBSERVED') === 'OBSERVED' && recordEvidence('REPORTED') === 'REPORTED' && recordEvidence('DISPUTED') === 'INFERRED' && recordEvidence('UNKNOWN') === 'INFERRED', 'V5 evidence maps to the three the task record keeps');
const t0 = must(createTaskRecord('t1', 'obj:1'), 'V6');
const t1 = must(recordVerification(t0, pass), 'V6');
check(t1.events.length === 1 && t1.events[0]!.phase === 'VERIFIED' && t1.events[0]!.code === 'VERIFY_PASSED' && t1.events[0]!.evidence === 'OBSERVED', 'V6 the record is written at the VERIFIED phase with observed evidence');
const t2 = must(recordVerification(t0, fail), 'V7');
check(t2.events[0]!.code === 'VERIFY_FAILED' && t2.events[0]!.evidence === 'INFERRED', 'V7 a record with a disputed clause carries the weakest evidence');
check(must(recordVerification(t0, record(verify(['5'], ['5']))), 'V8').events[0]!.ref === 'c1=VERIFIED', 'V8 the line names each clause');
const longClauses = record(verify(Array.from({ length: 40 }, () => '1'), Array.from({ length: 40 }, () => '1')));
check(must(recordVerification(t0, longClauses), 'V9').events[0]!.ref.length <= 190, 'V9 a long clause line is cut to fit a task event');

// ---- fix cycle: shape and refusals
const start = (budget = 10, rounds = 2): CycleState => must(startFixCycle(budget, rounds), 'start');
check(must(startFixCycle(5), 'C0').maxRounds === 2 && must(startFixCycle(5), 'C0').strikes === 0 && must(startFixCycle(5), 'C0').lastScore === null, 'C0 the default round limit is 2, strikes start at 0 and no score is held');
check(!startFixCycle(-1).ok && !startFixCycle(1.5).ok && !startFixCycle(5, 11).ok && !startFixCycle('x' as never).ok, 'C1 a bad budget or round limit is refused');
const obs = (o: Partial<CycleObservation> & { findings: FindingsSet }): CycleObservation => ({ verification: null, ownerDecisionPending: false, resource: 'GO', ...o });
const decide = (s: CycleState, o: CycleObservation): CycleDecision => must(decideNext(s, o), 'decide');
check(!decideNext({ ...start(), round: -1 } as never, obs({ findings: NO_FINDINGS })).ok && !decideNext(start(), null as never).ok && !decideNext(start(), { ...obs({ findings: NO_FINDINGS }), resource: 'MAYBE' as never }).ok, 'C2 a bad state or observation is refused');
const open = must(toFindings([flag('CRITIC', 'evidence', 'HIGH', 'RECHECK')]), 'C3');
const heavy = must(toFindings([flag('GAPS', 'missing-inputs', 'HIGH', 'RECHECK'), flag('CRITIC', 'evidence', 'HIGH', 'RECHECK')]), 'C3');
check(decide(start(), obs({ findings: NO_FINDINGS, verification: pass })).action === 'DONE' && decide(start(), obs({ findings: NO_FINDINGS, verification: pass })).reasonCode === 'VERIFIED_SUCCESS', 'C3 a passed check with nothing open is DONE');
check(decide(start(), obs({ findings: open, verification: pass })).reasonCode === 'VERIFIED_SUCCESS_WITH_OPEN_NOTES', 'C4 a passed check with open notes is DONE and says so');
check(decide(start(), obs({ findings: real, verification: pass })).action === 'ASK_OWNER' && decide(start(), obs({ findings: real, verification: pass })).reasonCode === 'CHECK_PASSED_COUNCIL_WANTS_OWNER', 'C5 a passed check never settles a council question to the owner');
check(decide(start(), obs({ findings: NO_FINDINGS, verification: pass, resource: 'STOP' })).action === 'DONE', 'C6 verified success is never blocked by a resource limit');
check(decide(start(), obs({ findings: NO_FINDINGS, verification: pass, ownerDecisionPending: true })).action === 'ASK_OWNER', 'C7 a pending owner decision comes first, even over success');
check(decide(start(), obs({ findings: must(toFindings([flag('GAPS', 'x', 'LOW', 'STOP')]), 'C8'), verification: pass })).action === 'STOP', 'C8 a council STOP beats success');
check(decide(start(), obs({ findings: open, verification: fail, resource: 'STOP' })).reasonCode === 'RESOURCES_BLOCKED', 'C9 resources STOP stops the work');
check(decide(start(), obs({ findings: open, verification: fail, resource: 'ASK_OWNER' })).reasonCode === 'RESOURCES_NEED_OWNER', 'C10 resources that need the owner ask');
const waited = decide({ ...start(), lastScore: 99, cyclesWithoutGain: 1, strikes: 1 }, obs({ findings: open, verification: fail, resource: 'WAIT' }));
check(waited.action === 'WAIT' && waited.state.round === 0 && waited.state.lastScore === 99 && waited.state.cyclesWithoutGain === 1 && waited.state.strikes === 1, 'C11 WAIT changes no counter');
const light = decide(start(), obs({ findings: open, verification: fail, resource: 'GO_LIGHT' }));
check(light.action === 'FIX' && light.light, 'C12 GO_LIGHT lets the fix go light');
check(decide(start(), obs({ findings: heavy, verification: fail })).action === 'FIX' && decide(start(), obs({ findings: heavy, verification: fail })).reasonCode === 'CHECK_FAILED_FIX', 'C13 a failed check starts a fix');
check(decide(start(), obs({ findings: open, verification: null })).action === 'RECHECK' && decide(start(), obs({ findings: open, verification: null })).reasonCode === 'COUNCIL_RECHECK', 'C14 a council that only asks for a recheck, with no failed check, gets a RECHECK');
check(decide(start(), obs({ findings: must(toFindings([flag('CRITIC', 'x', 'HIGH', 'ASK')]), 'C15') })).action === 'ASK_OWNER', 'C15 a council question with no pass goes to the owner');
check(decide(start(0), obs({ findings: open, verification: fail })).reasonCode === 'STEP_BUDGET_EXHAUSTED', 'C16 no step budget left stops');
check(decide(start(10, 0), obs({ findings: open, verification: fail })).reasonCode === 'ROUND_LIMIT', 'C17 a round limit of zero allows no fix');
const f1 = decide(start(), obs({ findings: heavy, verification: fail }));
check(f1.state.round === 1 && f1.state.stepBudget === 9 && f1.state.strikes === 1 && f1.state.lastScore === scoreOf(heavy, fail), 'C18 a fix counts one round, one step and one strike');
check(scoreOf(heavy, fail) === 8 + 4, 'C19 the score is the findings weight plus 4 per unverified clause');

// ---- the stop rules, each alone
const same = (s: CycleState) => decide(s, obs({ findings: heavy, verification: record(verify(['5'], ['6'])) }));
let s = start(20, 9);
const d1 = same(s); check(d1.action === 'FIX' && d1.gained === null, 'S1 first round: a fix, gain not yet known');
const d2 = same(d1.state); check(d2.action === 'FIX' && d2.gained === false && d2.state.cyclesWithoutGain === 1 && d2.state.strikes === 2, 'S2 second round with the same score: no gain counted once');
const d3 = same(d2.state); check(d3.action === 'STOP' && d3.reasonCode === 'TWO_CYCLES_WITHOUT_GAIN', 'S3 the second round without gain stops the cycle');
const onlyStrikes = (st: CycleState, score: number) => decide(st, obs({ findings: must(toFindings(score === 0 ? [] : [flag('GAPS', 'p' + score, 'HIGH', 'RECHECK')]), 'S4'), verification: record(verify(['5'], ['6'])) }));
let st = start(20, 9);
const e1 = onlyStrikes(st, 3); st = e1.state;
const e2 = decide(st, obs({ findings: NO_FINDINGS, verification: record(verify(['5'], ['6'])) })); st = e2.state;
const e3 = decide(st, obs({ findings: NO_FINDINGS, verification: record(verify(['5', '5'], ['6', '5'])) }));
check(e1.action === 'FIX' && e2.action === 'FIX' && e2.gained === true && e2.state.cyclesWithoutGain === 0 && e2.state.strikes === 2, 'S4 a round that lowers the score is a gain and resets the no-gain counter');
check(e3.action === 'STOP' && e3.reasonCode === 'TWO_STRIKES', 'S5 a failed check while two strikes are held stops, matching verifyAndRecover');
check(decide({ ...start(20, 2), round: 2 }, obs({ findings: heavy, verification: fail })).reasonCode === 'ROUND_LIMIT', 'S6 the round limit stops');
check(decide(start(), obs({ findings: open, verification: null })).state.strikes === 0, 'S7 a council recheck is no strike');

// ---- the loop always ends (seeded random walk, real counters)
let seed = 20261201;
const rnd = (m: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % m; };
const pool = [NO_FINDINGS, open, heavy, real, a, b];
const verifs = [null, pass, fail, record(verify(['5'], ['9'])), record(verify(['1', '2'], ['1', '3']))];
const resources = ['GO', 'GO_LIGHT', 'WAIT', 'ASK_OWNER', 'STOP'] as const;
let longest = 0; let ended = 0;
for (let run = 0; run < 3000; run += 1) {
  let state = start(1 + rnd(8), rnd(5)); let steps = 0;
  for (;;) {
    steps += 1;
    const d = decide(state, obs({ findings: pool[rnd(pool.length)]!, verification: verifs[rnd(verifs.length)]!, ownerDecisionPending: rnd(12) === 0, resource: resources[rnd(5)]! }));
    check(d.state.round >= state.round && d.state.round <= d.state.maxRounds && d.state.strikes <= 2 && d.state.stepBudget >= 0 && d.state.stepBudget <= state.stepBudget, 'L1 counters never go the wrong way or past their limits');
    check((d.action === 'FIX' || d.action === 'RECHECK') === (d.state.round === state.round + 1), 'L2 only a fix or a recheck spends a round');
    if (d.action !== 'FIX' && d.action !== 'RECHECK' && d.action !== 'WAIT') { ended += 1; break; }
    state = d.state;
    if (d.action === 'WAIT' && steps > 40) break;
    check(steps <= 60, 'L3 the loop ends');
  }
  if (steps > longest) longest = steps;
}
check(ended > 2500 && longest <= 41, 'L4 most random runs end by a decision, none loop on fixes (longest ' + longest + ')');

// ---- the whole cycle on real engines, recorded in a task record (Protocol One order is kept)
{
  let task: TaskRecord = must(createTaskRecord('t-cycle', 'obj:cycle'), 'R1');
  let cs = start(6, 2);
  const flagsRound1 = must(reviewProposal(proposal({ actionKind: 'WRITE', evidence: 'INFERRED', missingInputs: ['text'] })), 'R1');
  const findings1 = must(toFindings(flagsRound1), 'R1');
  const v1 = record(verify(['5'], ['6']));
  const d = decide(cs, obs({ findings: findings1, verification: v1 })); cs = d.state;
  task = must(recordVerification(task, v1), 'R1'); task = must(recordDecision(task, d), 'R1');
  check(d.action === 'ASK_OWNER' || d.action === 'FIX', 'R1 round one: missing input is a question or a fix, never DONE');
  const findings2 = must(toFindings(must(reviewProposal(proposal({ actionKind: 'WRITE', evidence: 'VERIFIED' })), 'R2')), 'R2');
  const v2 = record(verify(['5'], ['5']));
  const d2 = decide(cs, obs({ findings: findings2, verification: v2 }));
  task = must(recordVerification(task, v2), 'R2'); task = must(recordDecision(task, d2), 'R2');
  check(d2.action === 'DONE' && task.events.every((e, i) => e.seq === i + 1) && task.events.every((e) => e.phase === 'VERIFIED') && task.status === 'OPEN', 'R2 the second round verifies; every round sits at the VERIFIED phase and the record stays open for REPORTED');
  const stopped = must(recordDecision(must(createTaskRecord('t-stop', 'obj:s'), 'R3'), decide(start(0), obs({ findings: open, verification: fail }))), 'R3');
  check(stopped.status === 'STOPPED' && stopped.events[0]!.phase === 'STOPPED' && stopped.events[0]!.code === 'STOP_STEP_BUDGET_EXHAUSTED', 'R3 a STOP closes the task record with the reason as its code');
  check(!recordDecision(stopped, d2).ok, 'R4 a closed record refuses more events');
}
console.log('fixCycleS9: ' + n + ' checks; 0 failed');

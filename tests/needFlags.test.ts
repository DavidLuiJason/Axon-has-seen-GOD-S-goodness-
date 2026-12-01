// D57 (S4): need flags and the adaptive Protocol One checklist, compared with what the task record shows happened.
import { buildNeedFlags, buildChecklist, compareChecklist, type TurnFacts } from '../src/brain/mind/task/needFlags.ts';
import { startProtocolOne, recordStage } from '../src/brain/mind/task/protocolOne.ts';
import { PHASE_ORDER, appendEvent, type TaskPhase, type TaskRecord } from '../src/brain/mind/task/taskRecord.ts';
import { ACTION_SCHEMAS } from '../src/brain/mind/schema/actionSchemas.ts';

let checks = 0;
function check(ok: unknown, label: string): void { checks++; if (!ok) throw new Error('FAIL: ' + label); }
const facts = (over: Partial<TurnFacts> = {}): TurnFacts => ({ hasTool: true, effects: ['shows-result'], undo: 'not-needed', missingInputs: 0, steps: 1, judgedNeedsCouncil: false, ...over });
const needed = (f: TurnFacts): string => { const c = buildChecklist(buildNeedFlags(f)); return (Object.keys(PHASE_ORDER) as TaskPhase[]).filter((p) => c[p]).sort((a, b) => PHASE_ORDER[a] - PHASE_ORDER[b]).join(','); };

// the shapes the owner described: a greeting is tiny, a risky act is heavier
check(needed(facts({ hasTool: false, effects: [], undo: 'not-needed' })) === 'RECEIVED,REPORTED', 'N1 a plain answer (no tool): received and reported only');
check(needed(facts()) === 'RECEIVED,UNDERSTOOD,ACTED,VERIFIED,REPORTED', 'N2 a read-only tool: no plan, no council check, no look-ahead');
check(needed(facts({ effects: ['writes-file'], undo: 'by-removal' })) === 'RECEIVED,UNDERSTOOD,PLANNED,CHECKED,ACTED,VERIFIED,REPORTED', 'N3 a reversible write: plan and check, no look-ahead');
check(needed(facts({ effects: ['sends'], undo: 'irreversible' })) === 'RECEIVED,UNDERSTOOD,PLANNED,CHECKED,FORESEEN,ACTED,VERIFIED,REPORTED', 'N4 a send that cannot be undone: every stage');
check(needed(facts({ missingInputs: 1 })) === 'RECEIVED,UNDERSTOOD,REPORTED', 'N5 a missing input: the turn is a question back, no action, nothing to verify');
check(needed(facts({ steps: 3 })) === 'RECEIVED,UNDERSTOOD,PLANNED,CHECKED,FORESEEN,ACTED,VERIFIED,REPORTED', 'N6 several steps: plan, check and look ahead even when each step is harmless');
check(buildNeedFlags(facts({ effects: [], undo: 'irreversible' })).risk === 'HIGH', 'N7 an action declared irreversible is high risk even with no listed effect');
check(buildNeedFlags(facts({ effects: ['uses-network'] })).risk === 'LOW' && buildNeedFlags(facts({ effects: ['nonsense-effect'] })).risk === 'NONE', 'N8 reaching out is low risk; an unknown effect name counts for nothing');
check(buildNeedFlags(facts({ judgedNeedsCouncil: true })).risk === 'LOW', 'N9 a situation the council gate wants to see is at least low risk');
check(buildNeedFlags(facts({ effects: ['writes-file', 'uses-network'], undo: 'by-removal' })).risk === 'HIGH', 'N10 changing something AND reaching out is high risk');

// every real tool schema: received and reported always; risk never lowered by a declared effect that reaches out or cannot be undone
let withFinal = 0;
for (const s of ACTION_SCHEMAS) {
  const f = facts({ effects: [...s.effects], undo: s.undo });
  const flags = buildNeedFlags(f); const list = buildChecklist(flags);
  check(list.RECEIVED && list.REPORTED && list.UNDERSTOOD && list.ACTED && list.VERIFIED, 'N11 every real tool keeps the five core stages: ' + s.tool);
  if (s.effects.includes('sends') || s.effects.includes('spends') || s.effects.includes('deletes') || s.undo === 'irreversible') { withFinal++; check(flags.risk === 'HIGH' && list.FORESEEN && list.PLANNED && list.CHECKED, 'N12 a final effect always gets every stage: ' + s.tool); }
}
check(ACTION_SCHEMAS.length > 20, 'N13 the real schema list is read (' + ACTION_SCHEMAS.length + ' tools, ' + withFinal + ' with a final effect)');

// property: adding any effect to a fact set never lowers the checklist
const effects = ['shows-result', 'reads-file', 'writes-file', 'stores-note', 'changes-setting', 'uses-camera', 'uses-microphone', 'uses-network', 'sends', 'spends', 'deletes'];
const count = (f: TurnFacts): number => { const c = buildChecklist(buildNeedFlags(f)); return (Object.keys(PHASE_ORDER) as TaskPhase[]).filter((p) => c[p]).length; };
for (const a of effects) for (const b of effects) check(count(facts({ effects: [a, b], undo: 'by-removal' })) >= count(facts({ effects: [a], undo: 'by-removal' })), 'N14 monotonic ' + a + ' + ' + b);

// the comparison with what happened
const rec = (phases: TaskPhase[], stop = false): TaskRecord => {
  let r = startProtocolOne('t', 'obj'); if (!r.ok) throw new Error('start');
  let cur: TaskRecord = r.value;
  for (const p of phases) { const n = recordStage(cur, p, 'C', 'ref', 'OBSERVED'); if (!n.ok) throw new Error('stage ' + p); cur = n.value; }
  if (stop) { const n = appendEvent(cur, { phase: 'STOPPED', code: 'C', ref: 'ref', evidence: 'OBSERVED' }); if (!n.ok) throw new Error('stop'); cur = n.value; }
  return cur;
};
const readOnly = buildChecklist(buildNeedFlags(facts()));
const full: TaskPhase[] = ['RECEIVED', 'UNDERSTOOD', 'ACTED', 'VERIFIED', 'REPORTED'];
check(compareChecklist(readOnly, rec(full)).verdict === 'AS_PLANNED', 'C1 exactly what was needed happened');
const skipped = compareChecklist(readOnly, rec(['RECEIVED', 'UNDERSTOOD', 'ACTED', 'REPORTED']));
check(skipped.verdict === 'STAGES_MISSING' && skipped.missing.join() === 'VERIFIED', 'C2 a tool run that was never verified is named');
const more = compareChecklist(readOnly, rec(['RECEIVED', 'UNDERSTOOD', 'PLANNED', 'ACTED', 'VERIFIED', 'REPORTED']));
check(more.verdict === 'EXTRA_STAGES' && more.extra.join() === 'PLANNED', 'C3 a stage that was not needed is named, not blamed');
const both = compareChecklist(readOnly, rec(['RECEIVED', 'UNDERSTOOD', 'PLANNED', 'ACTED', 'REPORTED']));
check(both.verdict === 'BOTH' && both.missing.join() === 'VERIFIED' && both.extra.join() === 'PLANNED', 'C4 missing and extra together');
check(compareChecklist(readOnly, rec(['RECEIVED', 'UNDERSTOOD'], true)).verdict === 'STOPPED_EARLY', 'C5 a stopped task is stopped early, not blamed');
check(compareChecklist(buildChecklist(buildNeedFlags(facts({ hasTool: false, effects: [] }))), rec(['RECEIVED', 'REPORTED'])).verdict === 'AS_PLANNED', 'C6 a greeting that was received and reported is as planned');

// purity: inputs are never changed, same facts give the same answer, results are frozen
const frozen = Object.freeze({ ...facts({ effects: Object.freeze(['sends']) as unknown as string[] }) });
check(JSON.stringify(buildNeedFlags(frozen)) === JSON.stringify(buildNeedFlags(frozen)) && Object.isFrozen(buildNeedFlags(frozen)) && Object.isFrozen(buildChecklist(buildNeedFlags(frozen))), 'P1 pure and frozen');
const record = rec(full); const before = JSON.stringify(record); compareChecklist(readOnly, record);
check(JSON.stringify(record) === before, 'P2 the record is never changed');
console.log('S4 need flags passed ' + checks + ' checks');

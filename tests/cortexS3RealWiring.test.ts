// D56 S3 finish: the real sources fed with the REAL registries (same facts the liveAdmission test collects). Shadow: nothing is run.
import { buildRealCapabilitySources } from '../src/brain/mind/cortex/adapters/cortexS3RealSources.ts';
import { buildCapabilityView } from '../src/brain/mind/cortex/adapters/cortexS3CapabilityView.ts';
import { defaultCharter } from '../src/mind/charter/charter.ts';
import { admissionProblems, type AdmissionFacts } from '../src/tools/runners/liveAdmission.ts';
import { LIVE_SWITCHES, LIVE_TASKS, LIVE_CHOICES } from '../src/tools/runners/liveSwitches.ts';
import { findRunner } from '../src/tools/runners/runnerRegistry.ts';
import { ACTION_SCHEMAS, getSchema } from '../src/brain/mind/schema/actionSchemas.ts';
import { LANE_GUARDS } from '../src/brain/mind/laneGuards.ts';
import { createAxonEngine } from '../src/kernel/axonEngine.ts';
import { registerAxonToolsCapability } from '../src/capabilities/registerAxonTools.ts';
import { listChatActions } from '../src/capabilities/index.ts';

let checks = 0;
const check = (ok: boolean, label: string): void => { checks++; if (!ok) throw new Error('FAIL: ' + label); };
const quiet = console.log; console.log = (): void => undefined; registerAxonToolsCapability(); console.log = quiet;
const kernelIds = new Set(createAxonEngine().listActions().map((a) => a.id));
const chat = new Map(listChatActions().map((x) => [x.action.id, x.action.status]));
function factsFor(id: string): AdmissionFacts {
  const schema = getSchema(id);
  const task = Object.prototype.hasOwnProperty.call(LIVE_TASKS, id) ? LIVE_TASKS[id]! : null;
  return { id, hasRunner: findRunner(id) !== null, hasSchema: schema !== null, hasTaskEntry: task !== null, kernelActionRegistered: task !== null && kernelIds.has(task.actionId),
    chatActionAvailable: chat.get('act.' + id) === 'available', hasLaneGuard: Object.prototype.hasOwnProperty.call(LANE_GUARDS, id),
    schemaHasChoiceSlot: schema !== null && schema.slots.some((s) => s.kind === 'choice'), hasLiveChoices: Object.prototype.hasOwnProperty.call(LIVE_CHOICES, id) };
}
const { sources, explain } = buildRealCapabilitySources({ charter: defaultCharter(), integrityOk: true, now: '2026-12-01T00:00:00Z', spentToday: 0, admissionFactsOf: factsFor });
const ids = ACTION_SCHEMAS.map((s) => s.tool);
const view = buildCapabilityView(sources, { turnId: 'real', clauseRef: 'c', toolIds: ids, maxCandidates: ids.length });
const permOf = (id: string): string | undefined => view.permissions.find((p) => p.capabilityId === id)?.state;
let live = 0; let notLive = 0; const counts: Record<string, number> = {};
for (const schema of ACTION_SCHEMAS) {
  const id = schema.tool;
  const p = permOf(id)!;
  counts[p] = (counts[p] ?? 0) + 1;
  if (schema.effects.includes('sends') || schema.effects.includes('spends') || schema.effects.includes('deletes')) check(p !== 'ALLOW', id + ': sends/spends/deletes is never ALLOW');
  if (schema.effects.includes('spends')) check(p === 'NEVER', id + ': spending is NEVER under the default Charter');
  const problems = admissionProblems(factsFor(id));
  check(explain(id).admissionProblems?.join(',') === problems.join(','), id + ': explain matches liveAdmission');
  if (problems.length === 0) live++; else notLive++;
}
const onIds = Object.keys(LIVE_SWITCHES).filter((k) => LIVE_SWITCHES[k] === 'runner').sort();
const offenders = onIds.filter((id) => sources.admission(id) !== 'LIVE').map((id) => id + '[' + admissionProblems(factsFor(id)).join('+') + ']');
console.log('switched ON: ' + onIds.length + '; not admitted: ' + (offenders.join(' ') || 'none'));
check(offenders.length === 0, 'every tool switched ON is LIVE: ' + offenders.join(' '));
check(view.candidates.length > 0 && ids.length === ACTION_SCHEMAS.length, 'the view lists real candidates');
console.log(`CORTEX S3 real wiring passed ${checks} checks: ${ids.length} real tools, ${live} LIVE, ${notLive} not live, permissions ${JSON.stringify(counts)}, candidates ${view.candidates.length}`);

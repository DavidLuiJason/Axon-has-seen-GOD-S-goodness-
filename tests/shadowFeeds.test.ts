// Step 4 (D56): the shadow feeds reach the tap through the orchestrator; replies never change.
import { createOrchestrator } from '../src/brain/mind/orchestrator/orchestrator.ts';
import { createShadowFeeds } from '../src/brain/mind/orchestrator/shadowFeeds.ts';
import { tapCortex } from '../src/brain/mind/orchestrator/cortexTap.ts';
import { buildRealCapabilitySources } from '../src/brain/mind/cortex/adapters/cortexS3RealSources.ts';
import { defaultCharter } from '../src/mind/charter/charter.ts';
import type { AdmissionFacts } from '../src/tools/runners/liveAdmission.ts';
import { LIVE_TASKS, LIVE_CHOICES } from '../src/tools/runners/liveSwitches.ts';
import { findRunner } from '../src/tools/runners/runnerRegistry.ts';
import { getSchema } from '../src/brain/mind/schema/actionSchemas.ts';
import { LANE_GUARDS } from '../src/brain/mind/laneGuards.ts';
import { createAxonEngine } from '../src/kernel/axonEngine.ts';
import { registerAxonToolsCapability } from '../src/capabilities/registerAxonTools.ts';
import { listChatActions } from '../src/capabilities/index.ts';

let checks = 0;
const check = (ok: boolean, label: string): void => { checks++; if (!ok) throw new Error('FAIL: ' + label); };
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const ran = (body: string): string => body + '\n\nRan as task task-1: COMPLETED in 0 ms, from your exact input.';
const GOOD = { content: ran('That text has 3 words.\n\nWords: 3\nCharacters: 14 (12 without spaces)\nLetters: 12\nLines: 1'), source: 'runner:text-counter', taskId: 'task-1' };
const MSG = 'count words in "red blue green"';
// The app-level collection of admission facts (same facts the liveAdmission test collects). Still to be moved into the app by a later step.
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
const mk = (admissionFactsOf: (id: string) => AdmissionFacts | undefined) => buildRealCapabilitySources({ charter: defaultCharter(), integrityOk: true, now: '2026-12-01T00:00:00Z', spentToday: 0, admissionFactsOf }).sources;
const sources = mk(factsFor);
const feeds = createShadowFeeds(sources);

const direct = feeds({ turnId: 'task-1', toolId: 'text-counter', missingText: false });
check(direct.objective !== undefined && direct.capabilityView !== undefined && direct.foresight !== undefined, 'all three feeds are produced for a real tool turn');
check(direct.capabilityView!.candidates.length > 1, 'several real candidates, not one invented one');
check(direct.foresight!.status === 'PLAN_FOUND' && direct.foresight!.bestOrder.join() === 'task-1:c1', 'the look-ahead finds the one-step plan');
const tap = tapCortex({ turnId: 'task-1', toolId: 'text-counter', missingText: false, recheck: 'PASSED', judgment: null, ...direct });
check(tap.ok && tap.value.foresight?.status === 'PLAN_FOUND' && (tap.value.alternativesSeen ?? 0) > 1 && tap.value.brainToolChosen !== undefined, 'the tap records foresight and alternatives');
// A tool found but missing its text: with and without feeds the tap reaches the same decision (the brain's slot state is kept).
{
  const base = { turnId: 'task-2', toolId: 'text-counter', missingText: true, recheck: 'NONE' as const, judgment: null };
  const f = feeds({ turnId: 'task-2', toolId: 'text-counter', missingText: true });
  const a = tapCortex(base); const b = tapCortex({ ...base, ...f });
  check(a.ok && b.ok && a.value.kind === b.value.kind && a.value.agrees === b.value.agrees, 'missing-text turn: same decision with and without feeds');
}
check(Object.keys(feeds({ turnId: '', toolId: 'x', missingText: false })).length === 0, 'bad facts give no feeds, never a throw');
let escaped = false;
try { createShadowFeeds({ ...sources, permissionOf: () => { throw new Error('boom'); } })({ turnId: 't', toolId: 'text-counter', missingText: false }); } catch { escaped = true; }
check(!escaped, 'a throwing source never escapes');

async function run(options: Record<string, unknown>) {
  const brain = { async askWithTrace() { return { reply: GOOD, trace: { facts: [] } }; } };
  return createOrchestrator(brain as never, { mode: 'shadow', ...options } as never).ask({ text: MSG, place: 'chat' });
}
const plain = await run({});
const fed = await run({ shadowFeeds: feeds });
const thrower = await run({ shadowFeeds: () => { throw new Error('boom'); } });
check(same(plain.reply, fed.reply) && same(plain.reply, thrower.reply), 'the reply is identical with feeds, without feeds and with a throwing feeds function');
const pc = (plain.orchestration as { cortex?: Record<string, unknown> }).cortex;
const fc = (fed.orchestration as { cortex?: Record<string, unknown> }).cortex;
check(pc !== undefined && pc['foresight'] === undefined && pc['alternativesSeen'] === undefined, 'without feeds the tap record has no new fields');
check(fc !== undefined && (fc['foresight'] as { status: string }).status === 'PLAN_FOUND' && (fc['alternativesSeen'] as number) > 1, 'with feeds the tap record carries foresight and alternatives');
check(pc!['kind'] === fc!['kind'] && pc!['agrees'] === fc!['agrees'], 'the tap decision itself is the same with and without feeds');
// With NO admission facts the view cannot say the tool is live, so CORTEX declines: a recorded disagreement, never a changed reply.
const blind = await run({ shadowFeeds: createShadowFeeds(mk(() => undefined)) });
const bc = (blind.orchestration as { cortex?: Record<string, unknown> }).cortex;
check(bc !== undefined && bc['kind'] === 'DECLINE' && bc['agrees'] === false && same(blind.reply, plain.reply), 'unknown liveness is recorded as a disagreement and the reply is still unchanged');
check(same((plain.orchestration as Record<string, unknown>)['replyChanged'], (fed.orchestration as Record<string, unknown>)['replyChanged']), 'replyChanged is the same');
console.log(`Step 4 shadow feeds passed ${checks} checks`);

// D57: the app-level collector of admission facts and the shadow feeds wired inside withOrchestrator. Shadow: replies never change.
import { collectAdmissionFacts, createAppShadowFeeds } from '../src/brain/appShadowFeeds.ts';
import { withOrchestrator } from '../src/brain/orchestratedBrain.ts';
import { SHADOW_FEEDS } from '../src/brain/orchestratorMode.ts';
import { tapCortex } from '../src/brain/mind/orchestrator/cortexTap.ts';
import { admissionProblems } from '../src/tools/runners/liveAdmission.ts';
import { LIVE_SWITCHES } from '../src/tools/runners/liveSwitches.ts';
import { registerAxonToolsCapability } from '../src/capabilities/registerAxonTools.ts';

let checks = 0;
function check(ok: boolean, label: string): void { checks++; if (!ok) throw new Error('FAIL: ' + label); }
const quiet = console.log; console.log = (): void => undefined; registerAxonToolsCapability(); console.log = quiet;

check(SHADOW_FEEDS === 'on', 'the shipped switch is pinned on (changing it is a decision; set off to stop the feeds)');
const facts = collectAdmissionFacts('text-counter');
check(facts !== undefined && admissionProblems(facts).length === 0, 'a live tool has no admission problems');
const onIds = Object.keys(LIVE_SWITCHES).filter((id) => LIVE_SWITCHES[id] === 'runner');
const notAdmitted = onIds.filter((id) => { const f = collectAdmissionFacts(id); return f === undefined || admissionProblems(f).length > 0; });
check(onIds.length > 0 && notAdmitted.length === 0, 'every tool switched ON is admitted by the app collector: ' + notAdmitted.join(','));
const ghost = collectAdmissionFacts('no-such-tool');
check(ghost !== undefined && admissionProblems(ghost).length > 0 && ghost.hasSchema === false, 'an unknown tool is reported with problems, never as live');

// every tool in the schema list: each fact equals an independent reading of the registries (so a hard-wired fact is caught)
import { LIVE_TASKS as TASKS, LIVE_CHOICES as CHOICES } from '../src/tools/runners/liveSwitches.ts';
import { LANE_GUARDS as GUARDS } from '../src/brain/mind/laneGuards.ts';
import { createAxonEngine } from '../src/kernel/axonEngine.ts';
import { listChatActions } from '../src/capabilities/index.ts';
import { getSchema, listSchemas } from '../src/brain/mind/schema/actionSchemas.ts';
import { findRunner } from '../src/tools/runners/runnerRegistry.ts';
{
  const kernel = new Set(createAxonEngine().listActions().map((a) => a.id));
  const chat = new Map(listChatActions().map((x) => [x.action.id, x.action.status]));
  const own = (t: object, k: string): boolean => Object.prototype.hasOwnProperty.call(t, k);
  const ids = [...new Set([...listSchemas().map((x) => x.tool), ...Object.keys(LIVE_SWITCHES), ...Object.keys(GUARDS), ...Object.keys(TASKS)])];
  let withoutGuard = 0; let withoutTask = 0;
  for (const id of ids) {
    const f = collectAdmissionFacts(id); const sc = getSchema(id); const task = own(TASKS, id) ? TASKS[id]! : null;
    const want = { id, hasRunner: findRunner(id) !== null, hasSchema: sc !== null, hasTaskEntry: task !== null, kernelActionRegistered: task !== null && kernel.has(task.actionId), chatActionAvailable: chat.get('act.' + id) === 'available', hasLaneGuard: own(GUARDS, id), schemaHasChoiceSlot: sc !== null && sc.slots.some((s) => s.kind === 'choice'), hasLiveChoices: own(CHOICES, id) };
    check(JSON.stringify(f) === JSON.stringify(want), 'the collector reads the registries for ' + id);
    if (!want.hasLaneGuard) withoutGuard++; if (!want.hasTaskEntry) withoutTask++;
  }
  check(withoutGuard > 0 && withoutTask > 0, 'the comparison includes tools that lack a lane guard and a task entry (' + withoutGuard + ', ' + withoutTask + ')');
}
const feeds = createAppShadowFeeds();
// FINDING (shadow): a tool whose schema declares file effects is judged ASK by the default Charter while the brain runs it unasked, so CORTEX
// declines it for approval. That disagreement is what shadow mode exists to show; it is pinned so a change is noticed. Replies are unaffected.
const disagree: string[] = [];
for (const id of onIds) {
  const f = feeds({ turnId: 't-' + id, toolId: id, missingText: false });
  const tap = tapCortex({ turnId: 't-' + id, toolId: id, missingText: false, recheck: 'PASSED', judgment: null, ...f });
  const plain = tapCortex({ turnId: 't-' + id, toolId: id, missingText: false, recheck: 'PASSED', judgment: null });
  check(tap.ok && plain.ok && (tap.value.alternativesSeen ?? 0) > 1 && plain.value.agrees, 'the tap records alternatives and the plain tap agrees for ' + id);
  if (tap.ok && !tap.value.agrees) disagree.push(id + ':' + tap.value.reasonCodes.join('+'));
}
check(disagree.every((d) => d.endsWith(':APPROVAL_REQUIRED')) && disagree.length <= 2, 'only approval disagreements are recorded: ' + disagree.join(' '));
check(Object.keys(feeds({ turnId: '', toolId: '', missingText: false })).length >= 0, 'empty context never throws');

// Wiring: the same message with and without the feeds gives the same reply, and a failing feeds function changes nothing.
const mind = { async askWithTrace(req: { text: string }) { return { reply: { content: 'ok ' + req.text, source: 'runner:text-counter' }, trace: { utterance: { id: 'u', text: req.text, place: 'chat', at: 0 }, entries: [] } }; }, async ask(req: { text: string }) { return { content: 'ok ' + req.text, source: 'runner:text-counter' }; }, resetDialogue(): void {}, dialogueSnapshot() { return null; }, sources() { return []; } };
async function replyOf(feedsFn: unknown): Promise<string> {
  const b = withOrchestrator(mind as never, { mode: 'on', ...(feedsFn ? { shadowFeeds: feedsFn as never } : {}) });
  const out = await b.askWithTrace({ text: 'count words in "a b"', place: 'chat' } as never);
  return JSON.stringify(out.reply);
}
const plainReply = await replyOf(null);
check(plainReply === await replyOf(createAppShadowFeeds()), 'the reply is identical with the real feeds');
check(plainReply === await replyOf(() => { throw new Error('boom'); }), 'the reply is identical when the feeds function throws');
{
  const b = withOrchestrator(mind as never, { mode: 'on', shadowFeeds: createAppShadowFeeds() });
  await b.askWithTrace({ text: 'count words in "a b"', place: 'chat' } as never);
  const c = b.recentOrchestrations()[0]?.cortex;
  check(c !== undefined && (c.alternativesSeen ?? 0) > 1, 'with the real feeds the recorded CORTEX decision saw several alternatives');
  const b0 = withOrchestrator(mind as never, { mode: 'on' });
  await b0.askWithTrace({ text: 'count words in "a b"', place: 'chat' } as never);
  check(b0.recentOrchestrations()[0]?.cortex?.alternativesSeen === undefined, 'without feeds the record is the old one');
}
console.log('D57 app shadow feeds passed ' + checks + ' checks');

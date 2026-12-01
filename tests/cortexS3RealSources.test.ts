// D56 S3 finish: the real sources for the capability view, with injected facts. Pure; no registries needed.
import { buildRealCapabilitySources, EFFECT_CHARTER_TARGET, type RealSourceFacts } from '../src/brain/mind/cortex/adapters/cortexS3RealSources.ts';
import { buildCapabilityView } from '../src/brain/mind/cortex/adapters/cortexS3CapabilityView.ts';
import { defaultCharter } from '../src/mind/charter/charter.ts';
import { budgetView } from '../src/budget/budgetView.ts';
import { ACTION_SCHEMAS } from '../src/brain/mind/schema/actionSchemas.ts';
import type { ActionSchema, Effect } from '../src/brain/mind/schema/schemaTypes.ts';
import type { AdmissionFacts } from '../src/tools/runners/liveAdmission.ts';

let checks = 0;
const check = (ok: boolean, label: string): void => { checks++; if (!ok) throw new Error('FAIL: ' + label); };
const base = ACTION_SCHEMAS[0]!;
const schemaWith = (tool: string, effects: Effect[]): ActionSchema => ({ ...base, tool, effects, preconditions: [] });
const full: AdmissionFacts = { id: 'x', hasRunner: true, hasSchema: true, hasTaskEntry: true, kernelActionRegistered: true, chatActionAvailable: true, hasLaneGuard: true, schemaHasChoiceSlot: false, hasLiveChoices: false };
const schemas = [
  schemaWith('pure', ['shows-result']), schemaWith('reader', ['reads-file']), schemaWith('mailer', ['sends']), schemaWith('payer', ['spends']),
  schemaWith('remover', ['deletes']), schemaWith('mailpay', ['sends', 'spends']), schemaWith('web', ['uses-network']), schemaWith('writer', ['writes-file', 'shows-result']),
];
const facts = (over: Partial<RealSourceFacts> = {}): RealSourceFacts => ({ charter: defaultCharter(), integrityOk: true, now: '2026-12-01T00:00:00Z', spentToday: 0, schemas, admissionFactsOf: (id) => ({ ...full, id }), ...over });
const perm = (tool: string, over: Partial<RealSourceFacts> = {}): string => buildRealCapabilitySources(facts(over)).sources.permissionOf(tool);

// Permission: Charter decide() per effect, strictest wins.
check(perm('pure') === 'ALLOW' && buildRealCapabilitySources(facts()).explain('pure').code === 'PURE_LOCAL', 'a result-only tool touches no Charter lane');
check(perm('reader') === 'ALLOW', 'files.read is allowed by the default Charter');
check(perm('mailer') === 'ASK', 'sending asks');
check(perm('payer') === 'NEVER', 'spending is never');
check(perm('remover') === 'ASK', 'deleting asks');
check(perm('mailpay') === 'NEVER', 'strictest wins: ask + never = never');
check(perm('web') === 'ASK' && perm('writer') === 'ASK', 'network and writing ask');
check(perm('missing') === 'NEVER' && buildRealCapabilitySources(facts()).explain('missing').code === 'NO_SCHEMA', 'no schema = NEVER');
check(perm('mailer', { integrityOk: false }) !== 'ALLOW' && perm('reader', { integrityOk: false }) === 'NEVER', 'an unsigned Charter never loosens: reads that are not system reads are refused');
const noLane = defaultCharter(); delete (noLane.lanes as Record<string, unknown>)['files'];
check(perm('reader', { charter: noLane }) === 'NEVER', 'an action missing from the Charter is NEVER');
check(perm('reader', { charter: null as never }) === 'NEVER', 'an unreadable Charter is NEVER, not a throw');
const loose = defaultCharter(); loose.lanes['messages']!.actions['messages.send']!.level = 'allowed';
check(perm('mailer', { charter: loose }) === 'ALLOW', 'the view of the owner Charter follows the owner (the capability view still refuses ALLOW for sends)');
const rules = buildRealCapabilitySources(facts()).explain('mailpay');
check(rules.charterRuleIds.length === 2 && rules.charterRuleIds[0] === 'messages:messages.send' && rules.charterRuleIds[1] === 'money:money.pay', 'explain names the Charter rules used');
check(Object.keys(EFFECT_CHARTER_TARGET).length === 11, 'every schema effect has a decision in the table');

// Admission: facts in, LIVE / NOT_LIVE / UNKNOWN out.
const adm = (f: (id: string) => AdmissionFacts | undefined): string => buildRealCapabilitySources(facts({ admissionFactsOf: f })).sources.admission('pure');
check(adm((id) => ({ ...full, id })) === 'LIVE', 'all parts present = LIVE');
check(adm((id) => ({ ...full, id, hasRunner: false })) === 'NOT_LIVE', 'a missing part = NOT_LIVE');
check(adm(() => undefined) === 'UNKNOWN' && adm(() => { throw new Error('x'); }) === 'UNKNOWN' && adm(() => ({ ...full, id: '' })) === 'UNKNOWN', 'no facts, a throw or bad facts = UNKNOWN');
check(buildRealCapabilitySources(facts({ admissionFactsOf: (id) => ({ ...full, id, hasRunner: false }) })).explain('pure').admissionProblems?.join(',') === 'no-runner', 'explain lists the missing parts');

// Resource: budgetView outcome, otherwise UNKNOWN.
const st = (v: unknown): unknown => v;
const task = { domain: 'TASK', state: st({ capacity: { steps: 10 }, verificationReserve: {}, used: { steps: 51 }, observed: ['steps'], samples: { steps: 5 }, reservations: [] }), request: { steps: 1 } };
const direct = budgetView(task);
const res = (input: unknown): string => buildRealCapabilitySources(facts({ budgetInputOf: () => input })).sources.resourceOf('pure');
check(direct.ok && direct.value.outcome === 'BLOCKED' && res(task) === 'BLOCKED', 'the budget outcome (an overrun is BLOCKED) is passed through as budgetView gave it');
check(res({ domain: 'X' }) === 'UNKNOWN' && res(undefined) === 'UNKNOWN' && buildRealCapabilitySources(facts()).sources.resourceOf('pure') === 'UNKNOWN', 'no or invalid budget input = UNKNOWN');

// Through the capability view (its five rules still apply on top).
const view = buildCapabilityView(buildRealCapabilitySources(facts({ charter: loose })).sources, { turnId: 't', clauseRef: 'c', toolIds: ['pure', 'mailer', 'payer', 'missing'] });
const byTool = (id: string) => view.permissions.find((p) => p.capabilityId === id);
check(byTool('mailer') !== undefined && byTool('mailer')!.state !== 'ALLOW', 'even if the Charter allows it, the view never gives ALLOW to a sending tool');
check(byTool('payer')?.state === 'NEVER' && byTool('missing')?.state === 'NEVER', 'spending and unknown tools stay NEVER in the view');

// Purity: same facts, same answers; frozen facts survive.
const frozen = Object.freeze(facts());
const a = buildRealCapabilitySources(frozen).explain('mailpay'); const b = buildRealCapabilitySources(frozen).explain('mailpay');
check(JSON.stringify(a) === JSON.stringify(b), 'same facts give the same answer');
console.log(`CORTEX S3 real sources passed ${checks} checks`);

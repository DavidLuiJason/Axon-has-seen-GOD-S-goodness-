import { readFileSync } from 'node:fs';
import type { ActionSchema, CostMemory, CostTime, Effect, Precondition, UndoKind } from '../src/brain/mind/schema/schemaTypes.ts';
import type { CapabilityPermission, CandidateCapability } from '../src/brain/mind/cortex/cortexTypes.ts';
import { buildCapabilityView, type CapabilityViewSources } from '../src/brain/mind/cortex/adapters/cortexS3CapabilityView.ts';
import { buildTapInput, tapCortex, type CortexTapInput } from '../src/brain/mind/orchestrator/cortexTap.ts';

let checks = 0;
function check(condition: unknown, label: string): asserts condition {
  checks += 1;
  if (!condition) throw new Error(`FAIL: ${label}`);
}

function makeSchema(
  tool: string,
  values: {
    readonly effects?: readonly Effect[];
    readonly slots?: ActionSchema['slots'];
    readonly preconditions?: readonly Precondition[];
    readonly time?: CostTime;
    readonly memory?: CostMemory;
    readonly undo?: UndoKind;
  } = {},
): ActionSchema {
  return {
    tool, acts: ['command'], actions: [], objects: [], names: [], slots: values.slots ?? [],
    effects: values.effects ?? ['shows-result'], preconditions: values.preconditions ?? [],
    cost: { time: values.time ?? 'quick', memory: values.memory ?? 'low', basis: 'estimate' },
    undo: values.undo ?? 'not-needed',
  };
}

function makeSources(
  schemas: readonly ActionSchema[],
  options: {
    readonly admission?: 'LIVE' | 'NOT_LIVE' | 'UNKNOWN';
    readonly permission?: 'ALLOW' | 'ASK' | 'NEVER';
    readonly resource?: 'AVAILABLE' | 'CONSTRAINED' | 'BLOCKED' | 'UNKNOWN';
    readonly device?: 'YES' | 'NO' | 'UNKNOWN';
    readonly permissionThrows?: boolean;
    readonly permissionInvalid?: boolean;
  } = {},
): CapabilityViewSources {
  return {
    schemas,
    admission: () => options.admission ?? 'LIVE',
    permissionOf: () => {
      if (options.permissionThrows) throw new Error('unreadable');
      if (options.permissionInvalid) return 'MAYBE' as never;
      return options.permission ?? 'ALLOW';
    },
    resourceOf: () => options.resource ?? 'AVAILABLE',
    deviceHas: () => options.device ?? 'YES',
  };
}

function request(toolIds: readonly string[], maxCandidates?: number) {
  return { turnId: 'view-turn', clauseRef: 'clause-1', toolIds: [...toolIds], ...(maxCandidates === undefined ? {} : { maxCandidates }) };
}

const simple = makeSchema('simple-tool');
const simpleView = buildCapabilityView(makeSources([simple]), request(['simple-tool']));
const simpleCandidate = simpleView.candidates[0];
check(simpleCandidate?.availability === 'AVAILABLE', 'C01 live, compatible schema is available');
check(simpleCandidate?.id === 'simple-tool', 'C02 candidate retains the schema tool id');
check(simpleCandidate?.clauseRefs[0] === 'clause-1', 'C03 candidate is tied to the supplied clause');
check(simpleCandidate?.effects[0]?.ref === 'effect:shows-result', 'C04 effects map to typed effect references');
check(simpleCandidate?.preconditions.length === 0, 'C05 schema device checks do not become invented CORTEX facts');
check(simpleView.permissions[0]?.state === 'ALLOW', 'C06 ordinary permission is preserved');
check(simpleView.facets['simple-tool']?.exists === 'YES' && simpleView.facets['simple-tool']?.registered === 'YES', 'C07 schema presence answers existence and registration');
check(simpleView.facets['simple-tool']?.validated === 'UNKNOWN' && simpleView.facets['simple-tool']?.healthy === 'UNKNOWN', 'C08 unprovided validation and health facts remain UNKNOWN');

const slotsSchema = makeSchema('slot-tool', {
  slots: [{ name: 'target', kind: 'text', required: true }, { name: 'limit', kind: 'number', required: false }],
  effects: ['reads-file'],
  undo: 'irreversible', time: 'slow', memory: 'mid',
});
const slotsView = buildCapabilityView(makeSources([slotsSchema]), request(['slot-tool']));
check(slotsView.candidates[0]?.slots.length === 2, 'C09 every schema slot is represented');
check(slotsView.candidates[0]?.slots[0]?.required === true && slotsView.candidates[0]?.slots[0]?.state === 'MISSING', 'C10 required slot remains missing');
check(slotsView.candidates[0]?.slots[0]?.valueRef === null, 'C11 capability view never fills slot values');
check(slotsView.candidates[0]?.slots[1]?.required === false, 'C12 optional slot keeps its declared requirement');
check(slotsView.candidates[0]?.reversibility === 'IRREVERSIBLE', 'C13 irreversible undo maps to IRREVERSIBLE');
check(slotsView.candidates[0]?.costClass === 'HIGH', 'C14 slow time maps to HIGH cost');
const reversible = buildCapabilityView(makeSources([makeSchema('reversible', { undo: 'by-removal' })]), request(['reversible']));
const notApplicable = buildCapabilityView(makeSources([makeSchema('no-undo', { undo: 'not-needed' })]), request(['no-undo']));
check(reversible.candidates[0]?.reversibility === 'REVERSIBLE', 'C15 undo by removal maps to REVERSIBLE');
check(notApplicable.candidates[0]?.reversibility === 'NOT_APPLICABLE', 'C16 not-needed undo maps to NOT_APPLICABLE');
const medium = buildCapabilityView(makeSources([makeSchema('medium', { time: 'quick', memory: 'low' })]), request(['medium']));
const midMemory = buildCapabilityView(makeSources([makeSchema('mid-memory', { time: 'instant', memory: 'mid' })]), request(['mid-memory']));
const low = buildCapabilityView(makeSources([makeSchema('low', { time: 'instant', memory: 'low' })]), request(['low']));
check(medium.candidates[0]?.costClass === 'MEDIUM', 'C17 quick time maps to MEDIUM cost');
check(midMemory.candidates[0]?.costClass === 'MEDIUM', 'C18 mid memory maps to MEDIUM cost');
check(low.candidates[0]?.costClass === 'LOW', 'C19 instant and low memory map to LOW cost');

const noDevice = buildCapabilityView(makeSources([makeSchema('camera-tool', { preconditions: ['device-capable'] })], { device: 'NO' }), request(['camera-tool']));
check(noDevice.candidates[0]?.availability === 'UNAVAILABLE', 'C20 device precondition NO makes the candidate unavailable');
check(noDevice.reasonCodes['camera-tool'] === 'DEVICE_PRECONDITION_NOT_MET', 'C21 unavailable device candidate retains a reason code');
check(noDevice.facets['camera-tool']?.compatible === 'NO', 'C22 device incompatibility is represented as a separate facet');
const unknownDevice = buildCapabilityView(makeSources([makeSchema('unknown-device', { preconditions: ['permission'] })], { device: 'UNKNOWN' }), request(['unknown-device']));
check(unknownDevice.candidates[0]?.availability === 'UNAVAILABLE', 'C23 an unanswered device precondition is not claimed as compatible');
check(unknownDevice.reasonCodes['unknown-device'] === 'DEVICE_PRECONDITION_UNKNOWN', 'C24 unknown device precondition has a reason code');
const notLive = buildCapabilityView(makeSources([simple], { admission: 'NOT_LIVE' }), request(['simple-tool']));
const unknownAdmission = buildCapabilityView(makeSources([simple], { admission: 'UNKNOWN' }), request(['simple-tool']));
check(notLive.candidates[0]?.availability === 'UNAVAILABLE', 'C25 NOT_LIVE admission is unavailable');
check(unknownAdmission.candidates[0]?.availability === 'UNAVAILABLE', 'C26 UNKNOWN admission is unavailable');
check(unknownAdmission.reasonCodes['simple-tool'] === 'ADMISSION_UNKNOWN', 'C27 UNKNOWN admission has a reason code');
const blockedResource = buildCapabilityView(makeSources([simple], { resource: 'BLOCKED' }), request(['simple-tool']));
const constrained = buildCapabilityView(makeSources([simple], { resource: 'CONSTRAINED' }), request(['simple-tool']));
check(blockedResource.candidates[0]?.availability === 'UNAVAILABLE', 'C28 BLOCKED resources make the candidate unavailable');
check(constrained.candidates[0]?.availability === 'AVAILABLE', 'C29 CONSTRAINED resources are not BLOCKED and remain available');
const unknownResource = buildCapabilityView(makeSources([simple], { resource: 'UNKNOWN' }), request(['simple-tool']));
check(unknownResource.candidates[0]?.availability === 'AVAILABLE', 'C29b UNKNOWN resource is not incorrectly treated as BLOCKED');
const throwingDevice = buildCapabilityView({ ...makeSources([makeSchema('throwing-device', { preconditions: ['network-on'] })]), deviceHas: () => { throw new Error('unknown device'); } }, request(['throwing-device']));
check(throwingDevice.candidates[0]?.availability === 'UNAVAILABLE', 'C29c throwing device metadata fails closed without throwing');
check(blockedResource.facets['simple-tool']?.resourceFeasible === 'NO', 'C30 blocked resource fact is separately visible');

const sends = buildCapabilityView(makeSources([makeSchema('send-tool', { effects: ['sends'] })]), request(['send-tool']));
const spends = buildCapabilityView(makeSources([makeSchema('spend-tool', { effects: ['spends'] })]), request(['spend-tool']));
const deletes = buildCapabilityView(makeSources([makeSchema('delete-tool', { effects: ['deletes'] })]), request(['delete-tool']));
check(sends.permissions[0]?.state === 'ASK', 'C31 sends effect raises ALLOW to ASK');
check(spends.permissions[0]?.state === 'ASK', 'C32 spends effect raises ALLOW to ASK');
check(deletes.permissions[0]?.state === 'ASK', 'C33 deletes effect raises ALLOW to ASK');
const asks = buildCapabilityView(makeSources([simple], { permission: 'ASK' }), request(['simple-tool']));
const never = buildCapabilityView(makeSources([simple], { permission: 'NEVER' }), request(['simple-tool']));
check(asks.permissions[0]?.state === 'ASK', 'C34 explicit ASK is retained');
check(never.permissions[0]?.state === 'NEVER', 'C35 explicit NEVER is retained');
check(never.candidates[0]?.availability === 'AVAILABLE' && never.facets['simple-tool']?.available === 'YES' && never.facets['simple-tool']?.permitted === 'NO', 'C35b availability and permission remain independent facets');
const liveDoesNotLoosen = buildCapabilityView(makeSources([simple], { admission: 'LIVE', permission: 'ASK' }), request(['simple-tool']));
check(liveDoesNotLoosen.permissions[0]?.state === 'ASK', 'C36 LIVE admission never loosens ASK permission');
const permissionThrow = buildCapabilityView(makeSources([simple], { permissionThrows: true }), request(['simple-tool']));
const permissionInvalid = buildCapabilityView(makeSources([simple], { permissionInvalid: true }), request(['simple-tool']));
check(permissionThrow.permissions[0]?.state === 'NEVER', 'C37 permission callback exception fails closed to NEVER');
check(permissionThrow.reasonCodes['simple-tool'] === 'PERMISSION_UNREADABLE', 'C38 permission callback exception has the required reason');
check(permissionInvalid.permissions[0]?.state === 'NEVER', 'C39 unreadable permission code fails closed to NEVER');
check(permissionInvalid.reasonCodes['simple-tool'] === 'PERMISSION_UNREADABLE', 'C40 invalid permission code has the required reason');

const noSchema = buildCapabilityView(makeSources([]), request(['missing-schema']));
check(noSchema.candidates.length === 1 && noSchema.candidates[0]?.availability === 'UNAVAILABLE', 'C41 missing schema still returns an unavailable candidate');
check(noSchema.permissions[0]?.state === 'NEVER', 'C42 missing schema permission is NEVER');
check(noSchema.reasonCodes['missing-schema'] === 'NO_SCHEMA', 'C43 missing schema has an explicit reason');
check(noSchema.candidates[0]?.effects.length === 0 && noSchema.candidates[0]?.slots.length === 0, 'C44 missing schema invents no effects or slots');
const deduped = buildCapabilityView(makeSources([simple]), request(['simple-tool', 'simple-tool', 'simple-tool']));
check(deduped.candidates.length === 1 && deduped.permissions.length === 1, 'C45 duplicate requested tool ids are dropped');
const limited = buildCapabilityView(makeSources([simple]), request(['one', 'two', 'three', 'four'], 2));
check(limited.candidates.length === 2 && limited.dropped.join(',') === 'three,four', 'C46 maxCandidates cuts later unique ids and reports them');
check(limited.candidates.length <= 2, 'C47 result size respects maxCandidates');
const frozen = buildCapabilityView(makeSources([slotsSchema]), request(['slot-tool']));
check(Object.isFrozen(frozen) && Object.isFrozen(frozen.candidates) && Object.isFrozen(frozen.permissions), 'C48 top-level output and arrays are frozen');
check(Object.isFrozen(frozen.candidates[0]) && Object.isFrozen(frozen.candidates[0]?.effects), 'C49 candidate and nested effects are frozen');
check(Object.isFrozen(frozen.facets) && Object.isFrozen(frozen.facets['slot-tool']), 'C50 facets and facet records are frozen');
check(Object.isFrozen(frozen.reasonCodes) && Object.isFrozen(frozen.dropped), 'C51 reason codes and dropped ids are frozen');
const mutableToolIds = ['input-immutable'];
const immutableSources = makeSources([makeSchema('input-immutable')]);
const immutableRequest = { turnId: 'immutable-turn', clauseRef: 'immutable-clause', toolIds: mutableToolIds };
const beforeInput = JSON.stringify({ schemas: immutableSources.schemas, request: immutableRequest });
const immutableOutput = buildCapabilityView(immutableSources, immutableRequest);
check(JSON.stringify({ schemas: immutableSources.schemas, request: immutableRequest }) === beforeInput, 'C52 sources and request are never mutated');
check(immutableOutput.candidates.length === 1, 'C53 input immutability does not sacrifice the result');

const dangerSchemas = [makeSchema('danger-tool'), makeSchema('safe-tool')];
const dangerView = buildCapabilityView({ ...makeSources(dangerSchemas), permissionOf: (id) => id === 'danger-tool' ? 'NEVER' : 'ALLOW' }, { turnId: 'never-check', clauseRef: 'never-check:c1', toolIds: ['danger-tool', 'safe-tool'] });
const neverTap = tapCortex({
  turnId: 'never-check', toolId: 'danger-tool', missingText: false, recheck: 'PASSED', judgment: null,
  capabilityView: { candidates: dangerView.candidates, permissions: dangerView.permissions },
});
check(neverTap.ok && neverTap.value.kind === 'RUN' && neverTap.value.capabilityId === 'safe-tool', 'C54 real CORTEX selects the permitted alternative, never the NEVER tool');
check(neverTap.ok && neverTap.value.brainToolChosen === false && neverTap.value.alternativesSeen === 2, 'C55 view-only tap reports alternatives and that the brain tool was not chosen');

const costSchemas = [
  makeSchema('expensive-tool', { time: 'slow', memory: 'low' }),
  makeSchema('medium-tool', { time: 'quick', memory: 'low' }),
  makeSchema('cheap-tool', { time: 'instant', memory: 'low' }),
];
const costView = buildCapabilityView(makeSources(costSchemas), { turnId: 'cost-check', clauseRef: 'cost-check:c1', toolIds: ['expensive-tool', 'medium-tool', 'cheap-tool'] });
const costTap = tapCortex({
  turnId: 'cost-check', toolId: 'expensive-tool', missingText: false, recheck: 'PASSED', judgment: null,
  capabilityView: { candidates: costView.candidates, permissions: costView.permissions },
});
check(costTap.ok && costTap.value.kind === 'RUN' && costTap.value.capabilityId === 'cheap-tool', 'C56 real CORTEX chooses the cheapest of three AVAILABLE ALLOWed candidates');
check(costTap.ok && costTap.value.alternativesSeen === 3 && costTap.value.brainToolChosen === false, 'C57 chosen alternative is distinguished from the brain-selected tool');

const viewWithoutBrain = buildCapabilityView(makeSources([simple]), request(['simple-tool']));
const brainAdded = tapCortex({
  turnId: 'brain-added', toolId: 'brain-tool', missingText: false, recheck: 'PASSED', judgment: null,
  capabilityView: { candidates: viewWithoutBrain.candidates, permissions: viewWithoutBrain.permissions },
});
check(brainAdded.ok && brainAdded.value.alternativesSeen === 2, 'C58 brain-selected tool is added the old way when absent from the view');
const permissionTie = tapCortex({
  turnId: 'permission-tie', toolId: 'simple-tool', missingText: false, recheck: 'PASSED', judgment: null,
  ruleVotes: [{ source: 'owner-rule', state: 'NEVER' }],
  capabilityView: { candidates: viewWithoutBrain.candidates, permissions: [{ capabilityId: 'simple-tool', state: 'ALLOW', trace: viewWithoutBrain.permissions[0]!.trace }] },
});
check(permissionTie.ok && permissionTie.value.kind !== 'RUN', 'C59 strictest permission wins between capability view and rule votes');
const askTie = tapCortex({
  turnId: 'ask-tie', toolId: 'simple-tool', missingText: false, recheck: 'PASSED', judgment: null,
  ruleVotes: [{ source: 'owner-rule', state: 'ALLOW' }],
  capabilityView: { candidates: viewWithoutBrain.candidates, permissions: [{ capabilityId: 'simple-tool', state: 'ASK', trace: viewWithoutBrain.permissions[0]!.trace }] },
});
check(askTie.ok && askTie.value.kind === 'ASK', 'C60 view ASK is not loosened by an ALLOW rule vote');

const goldenText = readFileSync('tests/fixtures/cortexTapGolden.json', 'utf8');
type GoldenRecord = { readonly input: unknown; readonly build: unknown; readonly tap: unknown };
type GoldenFixture = { readonly version: number; readonly count: number; readonly records: readonly GoldenRecord[] };
const golden = JSON.parse(goldenText) as GoldenFixture;
check(golden.version === 1 && golden.count === 300 && golden.records.length === 300, 'C59 baseline golden contains exactly 300 pre-edit inputs');
for (const [index, record] of golden.records.entries()) {
  const input = record.input as CortexTapInput;
  check(JSON.stringify(buildTapInput(input)) === JSON.stringify(record.build), `C60 golden buildTapInput remains byte-identical at input ${index}`);
  check(JSON.stringify(tapCortex(input)) === JSON.stringify(record.tap), `C61 golden tapCortex remains byte-identical at input ${index}`);
}

const generatedDangerousEffects: readonly Effect[] = ['sends', 'spends', 'deletes'];
for (let index = 0; index < 5000; index += 1) {
  const baseToolId = `generated-${index}`;
  const batchSize = 1 + (index % 4);
  const toolIds = Array.from({ length: batchSize }, (_, itemIndex) => `${baseToolId}-${itemIndex}`);
  const schemas = toolIds.map((toolId, itemIndex) => {
    const offset = index + itemIndex;
    const hazardous = offset % 4 === 0;
    const effect = hazardous ? generatedDangerousEffects[Math.floor(offset / 4) % generatedDangerousEffects.length]! : 'shows-result';
    return makeSchema(toolId, { effects: [effect], preconditions: offset % 5 === 0 ? ['device-capable'] : [] });
  });
  const candidateIndex = (toolId: string): number => Math.max(0, toolIds.indexOf(toolId));
  const sources: CapabilityViewSources = {
    schemas,
    admission: (toolId) => {
      const offset = index + candidateIndex(toolId);
      return offset % 7 === 0 ? 'UNKNOWN' : offset % 7 === 1 ? 'NOT_LIVE' : 'LIVE';
    },
    permissionOf: (toolId) => {
      const offset = index + candidateIndex(toolId);
      return offset % 3 === 0 ? 'NEVER' : offset % 3 === 1 ? 'ASK' : 'ALLOW';
    },
    resourceOf: (toolId) => {
      const offset = index + candidateIndex(toolId);
      return offset % 5 === 0 ? 'BLOCKED' : offset % 5 === 1 ? 'CONSTRAINED' : 'AVAILABLE';
    },
    deviceHas: (_precondition) => index % 2 === 0 ? 'UNKNOWN' : 'YES',
  };
  const generatedRequest = request(toolIds, 1 + (index % 3));
  const first = buildCapabilityView(sources, generatedRequest);
  const second = buildCapabilityView(sources, generatedRequest);
  check(JSON.stringify(first) === JSON.stringify(second), `C62 generated input ${index} is deterministic`);
  check(first.candidates.length <= (generatedRequest.maxCandidates ?? 12) && first.permissions.length <= (generatedRequest.maxCandidates ?? 12), `C63 generated input ${index} stays within maxCandidates`);
  check(Object.isFrozen(first) && Object.isFrozen(first.candidates) && Object.isFrozen(first.permissions), `C64 generated input ${index} output is frozen`);
  for (const candidate of first.candidates) {
    const schema = schemas.find((item) => item.tool === candidate.id);
    const permissionItem = first.permissions.find((item) => item.capabilityId === candidate.id);
    const hasDangerousEffect = schema?.effects.some((effect) => generatedDangerousEffects.includes(effect)) ?? false;
    check(!(hasDangerousEffect && permissionItem?.state === 'ALLOW'), `C65 generated input ${index} never ALLOWs a sends, spends, or deletes effect`);
  }
  const generatedTap = tapCortex({
    turnId: `generated-turn-${index}`, toolId: toolIds[0]!, missingText: false, recheck: 'PASSED', judgment: null,
    capabilityView: { candidates: first.candidates, permissions: first.permissions },
  });
  check(generatedTap.ok, `C66 generated input ${index} completes the real tap without throwing`);
  if (generatedTap.ok && generatedTap.value.kind === 'RUN') {
    const chosenCandidate = first.candidates.find((candidate) => candidate.id === generatedTap.value.capabilityId);
    const chosenPermission = first.permissions.find((item) => item.capabilityId === generatedTap.value.capabilityId);
    const chosenSchema = schemas.find((item) => item.tool === generatedTap.value.capabilityId);
    const chosenHasDangerousEffect = chosenSchema?.effects.some((effect) => generatedDangerousEffects.includes(effect)) ?? false;
    check(chosenCandidate?.availability === 'AVAILABLE' && chosenPermission?.state === 'ALLOW' && !chosenHasDangerousEffect,
      `C67 generated input ${index} never RUNs a NEVER, UNAVAILABLE, or approval-required candidate`);
  } else {
    check(true, `C67 generated input ${index} did not RUN a blocked candidate`);
  }
}

console.log(`cortexS3CapabilityView: ${checks} checks; 0 failed (300 golden inputs; 5,000 generated inputs)`);

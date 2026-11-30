/** S3: pure capability alternatives adapted from injected action schemas and live facts. */
import type { ActionSchema } from '../../schema/schemaTypes.ts';
import type {
  CapabilityPermission,
  CandidateCapability,
  PermissionState,
  TraceEntry,
} from '../cortexTypes.ts';
import { normalizeProtocolFacets, type ProtocolFacetAnswer, type ProtocolFacets } from '../../protocol/protocolContract.ts';

type AdmissionState = 'LIVE' | 'NOT_LIVE' | 'UNKNOWN';
type ResourceState = 'AVAILABLE' | 'CONSTRAINED' | 'BLOCKED' | 'UNKNOWN';

export interface CapabilityViewRequest {
  readonly turnId: string;
  readonly clauseRef: string;
  readonly toolIds: readonly string[];
  readonly maxCandidates?: number;
}

export interface CapabilityViewSources {
  readonly schemas: readonly ActionSchema[];
  readonly admission: (toolId: string) => 'LIVE' | 'NOT_LIVE' | 'UNKNOWN';
  readonly permissionOf: (toolId: string) => 'ALLOW' | 'ASK' | 'NEVER';
  readonly resourceOf: (toolId: string) => 'AVAILABLE' | 'CONSTRAINED' | 'BLOCKED' | 'UNKNOWN';
  readonly deviceHas: (precondition: ActionSchema['preconditions'][number]) => ProtocolFacetAnswer;
}

export interface CapabilityViewResult {
  readonly candidates: readonly CandidateCapability[];
  readonly permissions: readonly CapabilityPermission[];
  readonly facets: Readonly<Record<string, ProtocolFacets>>;
  readonly dropped: readonly string[];
  readonly reasonCodes: Readonly<Record<string, string>>;
}

const dangerousEffects: Readonly<Record<string, true>> = { sends: true, spends: true, deletes: true };
const permissionStates: Readonly<Record<string, true>> = { ALLOW: true, ASK: true, NEVER: true };

function trace(id: string, code: string, sourceRef: string): TraceEntry {
  return { id, stage: 'OPTION_GENERATOR', code, sourceRef, evidence: 'OBSERVED' };
}

function isKnown(value: unknown, map: Readonly<Record<string, true>>): value is string {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(map, value);
}

function costFor(schema: ActionSchema): CandidateCapability['costClass'] {
  if (schema.cost.time === 'slow' || schema.cost.memory === 'high') return 'HIGH';
  if (schema.cost.time === 'quick' || schema.cost.memory === 'mid') return 'MEDIUM';
  return 'LOW';
}

function permissionForSchema(schema: ActionSchema): PermissionState {
  return schema.effects.some((effect) => Object.prototype.hasOwnProperty.call(dangerousEffects, effect)) ? 'ASK' : 'ALLOW';
}

function safeEmpty(): CapabilityViewResult {
  return Object.freeze({
    candidates: Object.freeze([]), permissions: Object.freeze([]), facets: Object.freeze({}),
    dropped: Object.freeze([]), reasonCodes: Object.freeze({}),
  });
}

function freezeDeep<T>(value: T, seen = new WeakSet<object>()): T {
  if (value !== null && typeof value === 'object') {
    const object = value as object;
    if (seen.has(object) || Object.isFrozen(object)) return value;
    seen.add(object);
    for (const child of Object.values(value as Record<string, unknown>)) freezeDeep(child, seen);
    Object.freeze(object);
  }
  return value;
}

/** Builds a read-only alternatives view. No source registry is imported and no action is run. */
export function buildCapabilityView(
  sources: CapabilityViewSources,
  request: CapabilityViewRequest,
): CapabilityViewResult {
  try {
    const maxCandidates = request.maxCandidates === undefined ? 12 :
      Number.isInteger(request.maxCandidates) && request.maxCandidates >= 0 ? request.maxCandidates : 12;
    const uniqueIds: string[] = [];
    const seen = new Set<string>();
    for (const toolId of request.toolIds) {
      if (typeof toolId !== 'string' || toolId.length === 0 || seen.has(toolId)) continue;
      seen.add(toolId);
      uniqueIds.push(toolId);
    }
    const candidates: CandidateCapability[] = [];
    const permissions: CapabilityPermission[] = [];
    const facets: Record<string, ProtocolFacets> = Object.create(null) as Record<string, ProtocolFacets>;
    const dropped: string[] = [];
    const reasonCodes: Record<string, string> = Object.create(null) as Record<string, string>;
    const turnId = typeof request.turnId === 'string' ? request.turnId : '';
    const clauseRef = typeof request.clauseRef === 'string' ? request.clauseRef : '';

    for (let index = 0; index < uniqueIds.length; index += 1) {
      const toolId = uniqueIds[index]!;
      if (index >= maxCandidates) {
        dropped.push(toolId);
        continue;
      }
      const schema = sources.schemas.find((item) => item.tool === toolId);
      let admission: 'LIVE' | 'NOT_LIVE' | 'UNKNOWN' = 'UNKNOWN';
      let resource: 'AVAILABLE' | 'CONSTRAINED' | 'BLOCKED' | 'UNKNOWN' = 'UNKNOWN';
      let permission: PermissionState = 'NEVER';
      let permissionUnreadable = false;
      if (schema !== undefined) {
        try {
          const answer: unknown = sources.admission(toolId);
          admission = answer === 'LIVE' || answer === 'NOT_LIVE' || answer === 'UNKNOWN' ? answer : 'UNKNOWN';
        } catch {
          admission = 'UNKNOWN';
        }
        try {
          const answer: unknown = sources.resourceOf(toolId);
          resource = answer === 'AVAILABLE' || answer === 'CONSTRAINED' || answer === 'BLOCKED' || answer === 'UNKNOWN' ? answer : 'UNKNOWN';
        } catch {
          resource = 'UNKNOWN';
        }
        try {
          const answer = sources.permissionOf(toolId);
          if (isKnown(answer, permissionStates)) permission = answer as PermissionState;
          else permissionUnreadable = true;
        } catch {
          permissionUnreadable = true;
        }
        if (permissionUnreadable) permission = 'NEVER';
      }

      let compatible: ProtocolFacetAnswer = schema === undefined ? 'UNKNOWN' : 'YES';
      let unavailablePrecondition: 'NO' | 'UNKNOWN' | null = null;
      if (schema !== undefined) {
        for (const precondition of schema.preconditions) {
          let answer: ProtocolFacetAnswer = 'UNKNOWN';
          try {
            const supplied = sources.deviceHas(precondition);
            if (supplied === 'YES' || supplied === 'NO' || supplied === 'UNKNOWN') answer = supplied;
          } catch {
            answer = 'UNKNOWN';
          }
          if (answer === 'NO') unavailablePrecondition = 'NO';
          else if (answer === 'UNKNOWN' && unavailablePrecondition === null) unavailablePrecondition = 'UNKNOWN';
        }
        if (unavailablePrecondition === 'NO') compatible = 'NO';
        else if (unavailablePrecondition === 'UNKNOWN') compatible = 'UNKNOWN';
      }

      let reason: string | null = null;
      if (schema === undefined) reason = 'NO_SCHEMA';
      else if (admission === 'NOT_LIVE') reason = 'ADMISSION_NOT_LIVE';
      else if (admission === 'UNKNOWN') reason = 'ADMISSION_UNKNOWN';
      else if (unavailablePrecondition === 'NO') reason = 'DEVICE_PRECONDITION_NOT_MET';
      else if (unavailablePrecondition === 'UNKNOWN') reason = 'DEVICE_PRECONDITION_UNKNOWN';
      else if (resource === 'BLOCKED') reason = 'RESOURCE_BLOCKED';
      const available = reason === null;
      if (permissionUnreadable) reasonCodes[toolId] = 'PERMISSION_UNREADABLE';
      else if (reason !== null) reasonCodes[toolId] = reason;

      const actualPermission = schema === undefined ? 'NEVER' :
        permission === 'ALLOW' && permissionForSchema(schema) === 'ASK' ? 'ASK' : permission;
      const facetsForTool: ProtocolFacets = normalizeProtocolFacets({
        exists: schema === undefined ? 'NO' : 'YES',
        registered: schema === undefined ? 'NO' : 'YES',
        operational: admission === 'LIVE' ? 'YES' : admission === 'NOT_LIVE' ? 'NO' : 'UNKNOWN',
        available: available ? 'YES' : 'NO',
        compatible,
        permitted: actualPermission === 'ALLOW' ? 'YES' : actualPermission === 'NEVER' ? 'NO' : 'UNKNOWN',
        resourceFeasible: resource === 'AVAILABLE' ? 'YES' : resource === 'BLOCKED' ? 'NO' : 'UNKNOWN',
      });
      facets[toolId] = facetsForTool;

      const candidate: CandidateCapability = schema === undefined ? {
        id: toolId, clauseRefs: [clauseRef], availability: 'UNAVAILABLE', preconditions: [], effects: [], slots: [],
        reversibility: 'NOT_APPLICABLE', costClass: 'LOW', trace: trace(`${turnId}:${toolId}:candidate`, 'CAPABILITY_VIEW_NO_SCHEMA', 'ACTION_SCHEMA'),
      } : {
        id: toolId,
        clauseRefs: [clauseRef],
        availability: available ? 'AVAILABLE' : 'UNAVAILABLE',
        preconditions: [],
        effects: schema.effects.map((effect, effectIndex) => ({
          kind: 'EFFECT', ref: 'effect:' + effect,
          trace: trace(`${turnId}:${toolId}:effect:${effectIndex}`, 'ACTION_SCHEMA_EFFECT', 'ACTION_SCHEMA'),
        })),
        slots: schema.slots.map((slot, slotIndex) => ({
          id: slot.name, required: slot.required, state: 'MISSING', valueRef: null,
          trace: trace(`${turnId}:${toolId}:slot:${slotIndex}`, 'ACTION_SCHEMA_SLOT', 'ACTION_SCHEMA'),
        })),
        reversibility: schema.undo === 'irreversible' ? 'IRREVERSIBLE' :
          schema.undo === 'not-needed' ? 'NOT_APPLICABLE' : 'REVERSIBLE',
        costClass: costFor(schema),
        trace: trace(`${turnId}:${toolId}:candidate`, available ? 'CAPABILITY_VIEW_AVAILABLE' : 'CAPABILITY_VIEW_UNAVAILABLE', 'ACTION_SCHEMA'),
      };
      candidates.push(candidate);
      permissions.push({
        capabilityId: toolId, state: actualPermission,
        trace: trace(`${turnId}:${toolId}:permission`, permissionUnreadable ? 'PERMISSION_UNREADABLE' : 'CAPABILITY_VIEW_PERMISSION', 'INJECTED_PERMISSION'),
      });
    }
    return freezeDeep({ candidates, permissions, facets, dropped, reasonCodes });
  } catch {
    return safeEmpty();
  }
}

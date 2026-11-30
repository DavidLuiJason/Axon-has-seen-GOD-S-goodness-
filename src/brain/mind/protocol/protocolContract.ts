/** Closed protocol metadata and independent status facets for the AXON Brain. */

export type ProtocolKind = 'ACTION' | 'MONITORING' | 'JUDGMENT' | 'UNDERSTANDING';
export type ProtocolOwnerSystem = 'CORTEX' | 'COUNCIL' | 'OTHER';
export type ProtocolSideEffects = 'NONE' | 'LOCAL_REVERSIBLE' | 'LOCAL_PERSISTENT' | 'EXTERNAL' | 'IRREVERSIBLE';
export type ProtocolLifecycle = 'REGISTERED' | 'VALIDATED' | 'AVAILABLE' | 'DEPRECATED' | 'DISABLED' | 'RETIRED';
export type ProtocolFacetAnswer = 'YES' | 'NO' | 'UNKNOWN';

export interface ProtocolDefinition {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly kind: ProtocolKind;
  readonly ownerSystem: ProtocolOwnerSystem;
  readonly sourceRef: string;
  readonly sideEffects: ProtocolSideEffects;
  readonly needsPermission: boolean;
  readonly lifecycle: ProtocolLifecycle;
}

export interface ProtocolFacets {
  readonly exists: ProtocolFacetAnswer;
  readonly registered: ProtocolFacetAnswer;
  readonly validated: ProtocolFacetAnswer;
  readonly operational: ProtocolFacetAnswer;
  readonly available: ProtocolFacetAnswer;
  readonly compatible: ProtocolFacetAnswer;
  readonly permitted: ProtocolFacetAnswer;
  readonly resourceFeasible: ProtocolFacetAnswer;
  readonly healthy: ProtocolFacetAnswer;
}

export type ProtocolValidationError =
  | 'NOT_OBJECT'
  | 'UNKNOWN_FIELD'
  | 'INVALID_ID'
  | 'INVALID_NAME'
  | 'INVALID_VERSION'
  | 'INVALID_KIND'
  | 'INVALID_OWNER_SYSTEM'
  | 'INVALID_SOURCE_REF'
  | 'INVALID_SIDE_EFFECTS'
  | 'INVALID_NEEDS_PERMISSION'
  | 'INVALID_LIFECYCLE';

export type ProtocolValidationResult =
  | { readonly ok: true; readonly value: ProtocolDefinition }
  | { readonly ok: false; readonly error: ProtocolValidationError };

const protocolKinds: Readonly<Record<string, true>> = {
  ACTION: true, MONITORING: true, JUDGMENT: true, UNDERSTANDING: true,
};
const owners: Readonly<Record<string, true>> = { CORTEX: true, COUNCIL: true, OTHER: true };
const sideEffects: Readonly<Record<string, true>> = {
  NONE: true, LOCAL_REVERSIBLE: true, LOCAL_PERSISTENT: true, EXTERNAL: true, IRREVERSIBLE: true,
};
const lifecycles: Readonly<Record<string, true>> = {
  REGISTERED: true, VALIDATED: true, AVAILABLE: true, DEPRECATED: true, DISABLED: true, RETIRED: true,
};
const facetAnswers: Readonly<Record<string, true>> = { YES: true, NO: true, UNKNOWN: true };
const definitionKeys: Readonly<Record<string, true>> = {
  id: true, name: true, version: true, kind: true, ownerSystem: true, sourceRef: true,
  sideEffects: true, needsPermission: true, lifecycle: true,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasCode(codes: Readonly<Record<string, true>>, value: unknown): value is string {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(codes, value);
}

function isToken(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.trim() !== value) return false;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    const valid = (code >= 48 && code <= 57) || (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) || code === 45 || code === 46 || code === 58 || code === 95;
    if (!valid) return false;
  }
  return true;
}

function isSourcePath(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith('src/') || !value.endsWith('.ts')) return false;
  if (value.trim() !== value) return false;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    const valid = (code >= 48 && code <= 57) || (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) || code === 45 || code === 46 || code === 47 || code === 95;
    if (!valid) return false;
  }
  const parts = value.split('/');
  if (parts.length < 2 || parts[0] !== 'src' || parts.some((part) => part.length === 0 || part === '.' || part === '..')) return false;
  return true;
}

/** Validates closed metadata without throwing, including on malformed runtime values. */
export function validateProtocolDefinition(value: unknown): ProtocolValidationResult {
  try {
    if (!isRecord(value)) return { ok: false, error: 'NOT_OBJECT' };
    if (Object.keys(value).some((key) => !Object.prototype.hasOwnProperty.call(definitionKeys, key))) {
      return { ok: false, error: 'UNKNOWN_FIELD' };
    }
    if (!isToken(value.id)) return { ok: false, error: 'INVALID_ID' };
    if (!isToken(value.name)) return { ok: false, error: 'INVALID_NAME' };
    if (typeof value.version !== 'number' || !Number.isInteger(value.version)) return { ok: false, error: 'INVALID_VERSION' };
    if (!hasCode(protocolKinds, value.kind)) return { ok: false, error: 'INVALID_KIND' };
    if (!hasCode(owners, value.ownerSystem)) return { ok: false, error: 'INVALID_OWNER_SYSTEM' };
    if (!isSourcePath(value.sourceRef)) return { ok: false, error: 'INVALID_SOURCE_REF' };
    if (!hasCode(sideEffects, value.sideEffects)) return { ok: false, error: 'INVALID_SIDE_EFFECTS' };
    if (typeof value.needsPermission !== 'boolean') return { ok: false, error: 'INVALID_NEEDS_PERMISSION' };
    if (!hasCode(lifecycles, value.lifecycle)) return { ok: false, error: 'INVALID_LIFECYCLE' };
    const definition: ProtocolDefinition = {
      id: value.id, name: value.name, version: value.version, kind: value.kind as ProtocolKind,
      ownerSystem: value.ownerSystem as ProtocolOwnerSystem, sourceRef: value.sourceRef,
      sideEffects: value.sideEffects as ProtocolSideEffects, needsPermission: value.needsPermission,
      lifecycle: value.lifecycle as ProtocolLifecycle,
    };
    return { ok: true, value: Object.freeze(definition) };
  } catch {
    return { ok: false, error: 'NOT_OBJECT' };
  }
}

/** Returns a frozen facet record; values outside the closed contract remain UNKNOWN. */
export function normalizeProtocolFacets(value: unknown): ProtocolFacets {
  const normalized: ProtocolFacets = {
    exists: 'UNKNOWN', registered: 'UNKNOWN', validated: 'UNKNOWN', operational: 'UNKNOWN',
    available: 'UNKNOWN', compatible: 'UNKNOWN', permitted: 'UNKNOWN', resourceFeasible: 'UNKNOWN', healthy: 'UNKNOWN',
  };
  if (!isRecord(value)) return Object.freeze(normalized);
  try {
    const mutable: Record<string, ProtocolFacetAnswer> = { ...normalized };
    for (const key of Object.keys(normalized)) {
      const answer = value[key];
      if (hasCode(facetAnswers, answer)) mutable[key] = answer as ProtocolFacetAnswer;
    }
    return Object.freeze(mutable as unknown as ProtocolFacets);
  } catch {
    return Object.freeze(normalized);
  }
}

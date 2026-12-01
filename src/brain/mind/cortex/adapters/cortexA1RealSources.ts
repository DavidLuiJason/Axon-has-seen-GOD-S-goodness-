/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Director D321 (2026-12-01), S5: bind CORTEX adapter A1 (cortexA1Knowledge.ts) to REAL knowledge slots (the English dictionary first).
 * PURE: the caller passes the slots; nothing here opens the dictionary, reads message text or lists words.
 * FL15 ADMISSION: a source is VERIFIED only when the caller says it was admitted (the owner approved its source). An unadmitted source
 * is bound as UNKNOWN, so A1 reports UNVERIFIED_KNOWLEDGE_SOURCE and adds no hit. Duplicate source ids keep the first and are reported.
 * Notes and archives bind the same way when their slots exist; none is invented here.
 */
import type { KnowledgeSlot } from '../../../knowledge/slot.ts';
import type { KnowledgeSourceBinding, KnowledgeSourceKind } from '../knowledgeNeed.ts';
import type { KnowledgeLookup } from './cortexA1Knowledge.ts';

export const DICTIONARY_SOURCE_ID = 'dictionary:oewn-2025';

export interface KnowledgeSourceInput {
  readonly sourceId: string;
  readonly kind: KnowledgeSourceKind;
  readonly slot: Pick<KnowledgeSlot, 'status' | 'lookup'>;
  /** True only when the owner admitted this source (FL15). */
  readonly admitted: boolean;
}
export interface BoundKnowledgeSources {
  readonly bindings: readonly KnowledgeSourceBinding[];
  readonly rejected: readonly string[];
}

const kinds: Readonly<Record<string, true>> = { DICTIONARY: true, NOTES: true, ARCHIVE: true };
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 240;

export function bindKnowledgeSources(inputs: readonly KnowledgeSourceInput[]): BoundKnowledgeSources {
  const bindings: KnowledgeSourceBinding[] = [];
  const rejected: string[] = [];
  const seen = new Set<string>();
  for (const input of Array.isArray(inputs) ? inputs : []) {
    const ok = input !== null && typeof input === 'object' && isText(input.sourceId) && typeof input.kind === 'string' &&
      Object.prototype.hasOwnProperty.call(kinds, input.kind) && input.slot !== null && typeof input.slot === 'object' &&
      typeof input.slot.status === 'function' && typeof input.slot.lookup === 'function' && typeof input.admitted === 'boolean';
    if (!ok) { rejected.push(isText((input as KnowledgeSourceInput | undefined)?.sourceId) ? `${(input as KnowledgeSourceInput).sourceId}:BAD_SOURCE` : 'BAD_SOURCE'); continue; }
    if (seen.has(input.sourceId)) { rejected.push(`${input.sourceId}:DUPLICATE_SOURCE_ID`); continue; }
    seen.add(input.sourceId);
    bindings.push({
      sourceId: input.sourceId, kind: input.kind, slot: { status: input.slot.status.bind(input.slot), lookup: input.slot.lookup.bind(input.slot) },
      trace: { id: `cx-a1-source:${input.sourceId}`, stage: 'OPTION_GENERATOR', code: input.admitted ? 'ADMITTED_SOURCE' : 'UNADMITTED_SOURCE', sourceRef: input.sourceId, evidence: input.admitted ? 'VERIFIED' : 'UNKNOWN' },
    });
  }
  return { bindings: Object.freeze(bindings), rejected: Object.freeze(rejected) };
}

/** The `lookup` argument of gatherKnowledge(): hands A1 the bound sources; A1 and knowledgeNeed pick the ones the clause needs. */
export function createKnowledgeLookup(inputs: readonly KnowledgeSourceInput[]): KnowledgeLookup {
  const { bindings } = bindKnowledgeSources(inputs);
  return async () => bindings;
}

/** The English dictionary as an A1 source. The caller states admission: the app passes true (core dictionary, FL5 and roadmap section 9). */
export function dictionaryKnowledgeSource(slot: Pick<KnowledgeSlot, 'status' | 'lookup'>, admitted: boolean): KnowledgeSourceInput {
  return { sourceId: DICTIONARY_SOURCE_ID, kind: 'DICTIONARY', slot, admitted };
}

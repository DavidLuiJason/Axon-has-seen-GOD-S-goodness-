/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * S2 (Director D56, 2026-12-01): DIRECTIVE UNDERSTANDING. The typed record of what the owner asked THIS turn, built only from typed facts the brain
 * already produced (the resolved tool and its missing slots). It never reads message text (FL13). Today it carries one clause per turn: the real
 * objective replaces the tap's invented one with the same content, so nothing changes yet; later stages (S4 needs, S6 meaning events, S8 plans)
 * add clauses, concepts and needs here. Evidence is OBSERVED because the brain's own resolution is the source.
 */
import type { CortexEngineResult, ObjectiveRef, TraceEntry } from '../cortex/cortexTypes.ts';

export interface UnderstoodClause {
  readonly id: string;
  readonly kind: 'TOOL_REQUEST' | 'NO_TOOL';
  readonly toolId: string;
  readonly targetRef: string;
  readonly missingSlots: readonly string[];
}
export interface DirectiveUnderstanding {
  readonly objectiveId: string;
  readonly turnId: string;
  readonly clauses: readonly UnderstoodClause[];
  readonly source: 'BRAIN_RESOLUTION';
}
export interface DirectiveFacts { readonly turnId: string; readonly toolId: string; readonly missingSlots: readonly string[] }

const MAX_TEXT = 200;
const MAX_SLOTS = 20;
const ok = (v: unknown, allowEmpty: boolean): v is string => typeof v === 'string' && v.length <= MAX_TEXT && (allowEmpty || v.trim().length > 0);

export function buildDirectiveUnderstanding(facts: DirectiveFacts): CortexEngineResult<DirectiveUnderstanding> {
  const slots = facts !== null && typeof facts === 'object' ? facts.missingSlots : undefined;
  if (facts === null || typeof facts !== 'object' || !ok(facts.turnId, false) || !ok(facts.toolId, true) || !Array.isArray(slots) || slots.length > MAX_SLOTS || !slots.every((s) => ok(s, false))) {
    return { ok: false, error: 'bad-input', message: 'A directive needs a turn id, a tool id (may be empty) and a list of missing slot names.' } as CortexEngineResult<DirectiveUnderstanding>;
  }
  const clause: UnderstoodClause = Object.freeze({ id: facts.turnId + ':c1', kind: facts.toolId === '' ? 'NO_TOOL' as const : 'TOOL_REQUEST' as const, toolId: facts.toolId, targetRef: 'result:' + (facts.toolId || 'tool'), missingSlots: Object.freeze([...slots]) });
  const value: DirectiveUnderstanding = Object.freeze({ objectiveId: facts.turnId, turnId: facts.turnId, clauses: Object.freeze([clause]), source: 'BRAIN_RESOLUTION' as const });
  return { ok: true, value } as CortexEngineResult<DirectiveUnderstanding>;
}

function trace(id: string, code: string): TraceEntry { return { id, stage: 'INPUT', code, sourceRef: id, evidence: 'OBSERVED' }; }

/** The CORTEX objective for this understanding. For one tool clause it equals, field for field, what the tap used to invent. */
export function toObjectiveRef(understanding: DirectiveUnderstanding): ObjectiveRef {
  const id = understanding.turnId;
  const clauses = understanding.clauses.map((c) => ({
    id: c.id, targetRef: c.targetRef,
    meaning: { id: id + ':m1', speechAct: 'REQUEST' as const, conceptRefs: [], slots: [], successTest: { id: id + ':s1', targetRef: c.targetRef, operator: 'EQUALS' as const, expected: true, trace: trace(id + ':s1t', 'TOOL_RESULT_PRESENT') }, allowedSubgoalRefs: [], trace: trace(id + ':m1t', 'MEANING_FROM_BRAIN') },
    trace: trace(id + ':c1t', 'CLAUSE_FROM_BRAIN'),
  }));
  return { originalRequestId: id, clauses, trace: trace(id + ':obj', 'OBJECTIVE_FROM_BRAIN') } as unknown as ObjectiveRef;
}

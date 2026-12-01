/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * S1 (Director D56, 2026-12-01): PROTOCOL ONE, SKELETON. Protocol One is the standard path every task takes: RECEIVED, UNDERSTOOD, PLANNED, CHECKED,
 * FORESEEN, ACTED, VERIFIED, REPORTED (STOPPED from anywhere). This skeleton only RECORDS which stages a task reached, in a task record.
 * It decides nothing, runs nothing and is called by nothing yet. The adaptive checklist (which stages a task needs) is stage S4.
 */
import { appendEvent, createTaskRecord, PHASE_ORDER, type TaskEvidence, type TaskPhase, type TaskRecord } from './taskRecord.ts';
import type { CortexEngineResult } from '../cortex/cortexTypes.ts';

export function startProtocolOne(taskId: string, objectiveRef: string): CortexEngineResult<TaskRecord> { return createTaskRecord(taskId, objectiveRef); }
export function recordStage(record: TaskRecord, phase: TaskPhase, code: string, ref: string, evidence: TaskEvidence): CortexEngineResult<TaskRecord> {
  return appendEvent(record, { phase, code, ref, evidence });
}

export interface ProtocolOneSummary {
  readonly reached: TaskPhase | null;
  readonly skipped: readonly TaskPhase[];
  readonly complete: boolean;
  readonly stopped: boolean;
}
/** Which stages were reached and which earlier stages were never recorded (a skipped stage is a finding, not an error). */
export function protocolOneSummary(record: TaskRecord): ProtocolOneSummary {
  const seen = new Set<TaskPhase>(record.events.map((e) => e.phase));
  let reached: TaskPhase | null = null;
  for (const event of record.events) if (event.phase !== 'STOPPED' && (reached === null || PHASE_ORDER[event.phase] > PHASE_ORDER[reached])) reached = event.phase;
  const skipped = (Object.keys(PHASE_ORDER) as TaskPhase[]).filter((p) => p !== 'STOPPED' && reached !== null && PHASE_ORDER[p] < PHASE_ORDER[reached] && !seen.has(p));
  return { reached, skipped, complete: record.status === 'DONE', stopped: record.status === 'STOPPED' };
}

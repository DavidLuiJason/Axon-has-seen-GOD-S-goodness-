/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * S9 part 2 (Director D84, 2026-12-01): THE VERIFICATION RECORD.
 * verifyOutcome (verify/verify.ts) and verifyAndRecover (cortex/verifyRecover.ts) each return a report. This file keeps what a later reader needs in one
 * small frozen record and writes it into the task record. A claim of success is allowed ONLY when the verification says so; nothing here can widen it.
 * Pure; no message text is read. The fix cycle writes its rounds as events at the VERIFIED phase because a task record never goes back to an earlier phase.
 */
import type { VerifyReport, ClauseStatus } from '../verify/verify.ts';
import type { VerifyRecoverResult, RecoveryOutcome } from '../cortex/verifyRecover.ts';
import { appendEvent, type TaskEvidence, type TaskRecord } from './taskRecord.ts';
import type { CortexEngineResult } from '../cortex/cortexTypes.ts';

export interface VerificationClause { readonly id: string; readonly status: ClauseStatus; readonly evidence: string }
export interface VerificationRecord {
  readonly overall: VerifyReport['overall'];
  readonly mayClaimSuccess: boolean;
  readonly nextAction: VerifyReport['nextAction'];
  readonly clauses: readonly VerificationClause[];
  readonly unverifiedCount: number;
  readonly recovery: RecoveryOutcome | null;
  readonly reasonCode: string;
  readonly independentPathUsed: boolean;
}

const bad = <T>(message: string): CortexEngineResult<T> => ({ ok: false, error: 'bad-input', message }) as CortexEngineResult<T>;
const OVERALL: Readonly<Record<string, true>> = Object.freeze({ PASSED: true, FAILED: true, INCOMPLETE: true, UNCLEAR: true });
const MAX_REF = 190;

function reportValid(value: unknown): value is VerifyReport {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return typeof r['overall'] === 'string' && Object.prototype.hasOwnProperty.call(OVERALL, r['overall']) && typeof r['mayClaimSuccess'] === 'boolean' && typeof r['nextAction'] === 'string' &&
    Array.isArray(r['clauses']) && (r['clauses'] as unknown[]).every((c) => typeof c === 'object' && c !== null && typeof (c as Record<string, unknown>)['id'] === 'string' && typeof (c as Record<string, unknown>)['status'] === 'string');
}

/** Build the record from a verification report, with the recovery decision when there is one. A report that claims success without passing is refused. */
export function buildVerificationRecord(report: VerifyReport, recovery: VerifyRecoverResult | null = null): CortexEngineResult<VerificationRecord> {
  try {
    if (!reportValid(report)) return bad('A verification record needs a verification report.');
    if (report.mayClaimSuccess && report.overall !== 'PASSED') return bad('A report may claim success only when it passed.');
    const clauses = report.clauses.map((c) => Object.freeze({ id: c.id, status: c.status, evidence: String(c.evidence) }));
    const unverifiedCount = clauses.filter((c) => c.status !== 'VERIFIED').length;
    const rec: VerificationRecord = Object.freeze({
      overall: report.overall, mayClaimSuccess: report.mayClaimSuccess, nextAction: report.nextAction, clauses: Object.freeze(clauses), unverifiedCount,
      recovery: recovery === null ? null : recovery.outcome, reasonCode: recovery === null ? '' : recovery.reasonCode, independentPathUsed: recovery === null ? false : recovery.independentPathUsed,
    });
    return { ok: true, value: rec };
  } catch { return bad('The verification record could not be built.'); }
}

/** A task-record event keeps only observed or reported evidence; a verified claim is still "observed" for the record. */
export function recordEvidence(label: string): TaskEvidence {
  if (label === 'VERIFIED' || label === 'OBSERVED') return 'OBSERVED';
  if (label === 'REPORTED') return 'REPORTED';
  return 'INFERRED';
}

/** One compact line per clause, cut to fit a task event. */
export function clauseLine(record: VerificationRecord): string {
  const line = record.clauses.map((c) => c.id + '=' + c.status).join(',');
  return line.length === 0 ? 'no-clauses' : line.length > MAX_REF ? line.slice(0, MAX_REF) : line;
}

/** Write the verification into the task record at the VERIFIED phase. The event carries the WEAKEST clause evidence (observed beats reported beats inferred); no clauses means inferred. */
export function recordVerification(task: TaskRecord, record: VerificationRecord): CortexEngineResult<TaskRecord> {
  const strength: Readonly<Record<TaskEvidence, number>> = { OBSERVED: 2, REPORTED: 1, INFERRED: 0 };
  let evidence: TaskEvidence = record.clauses.length === 0 ? 'INFERRED' : 'OBSERVED';
  for (const c of record.clauses) { const e = recordEvidence(c.evidence); if (strength[e] < strength[evidence]) evidence = e; }
  return appendEvent(task, { phase: 'VERIFIED', code: 'VERIFY_' + record.overall, ref: clauseLine(record), evidence });
}

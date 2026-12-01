/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * S1 (Director D56, 2026-12-01): the TASK RECORD and its write-ahead journal. RECORDS ONLY: pure functions over plain data. Nothing here runs a tool,
 * reads message text, touches a clock or a disk. The caller owns storage; packJournal gives it one small string (packed text, never sent anywhere).
 * Write-ahead rule: an event is written as INTENT before the work and COMMIT after it. After a crash, resumeFromJournal rebuilds every record from
 * COMMITTED events only and lists each INTENT without a COMMIT as unfinished, so the caller asks or redoes; it never assumes the step happened.
 */
import { packText, unpackText } from '../memory/packedText.ts';
import type { CortexEngineResult } from '../cortex/cortexTypes.ts';

export type TaskPhase = 'RECEIVED' | 'UNDERSTOOD' | 'PLANNED' | 'CHECKED' | 'FORESEEN' | 'ACTED' | 'VERIFIED' | 'REPORTED' | 'STOPPED';
export type TaskEvidence = 'OBSERVED' | 'INFERRED' | 'REPORTED';
export const PHASE_ORDER: Readonly<Record<TaskPhase, number>> = Object.freeze({ RECEIVED: 0, UNDERSTOOD: 1, PLANNED: 2, CHECKED: 3, FORESEEN: 4, ACTED: 5, VERIFIED: 6, REPORTED: 7, STOPPED: 8 });
const EVIDENCE: Readonly<Record<TaskEvidence, true>> = Object.freeze({ OBSERVED: true, INFERRED: true, REPORTED: true });
export const MAX_TASK_EVENTS = 200;
const MAX_TEXT = 200;

export interface TaskEventInput { readonly phase: TaskPhase; readonly code: string; readonly ref: string; readonly evidence: TaskEvidence }
export interface TaskEvent extends TaskEventInput { readonly seq: number }
export interface TaskRecord { readonly id: string; readonly objectiveRef: string; readonly events: readonly TaskEvent[]; readonly status: 'OPEN' | 'DONE' | 'STOPPED' }
export type JournalEntry = { readonly kind: 'INTENT' | 'COMMIT'; readonly recordId: string; readonly objectiveRef: string; readonly seq: number; readonly event?: TaskEventInput };
export type Journal = readonly JournalEntry[];

const bad = <T>(message: string): CortexEngineResult<T> => ({ ok: false, error: 'bad-input', message }) as CortexEngineResult<T>;
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= MAX_TEXT;
const isPhase = (v: unknown): v is TaskPhase => typeof v === 'string' && Object.prototype.hasOwnProperty.call(PHASE_ORDER, v);
const isEvidence = (v: unknown): v is TaskEvidence => typeof v === 'string' && Object.prototype.hasOwnProperty.call(EVIDENCE, v);
const isEvent = (v: unknown): v is TaskEventInput => {
  if (typeof v !== 'object' || v === null) return false;
  const e = v as Record<string, unknown>;
  return isPhase(e['phase']) && text(e['code']) && text(e['ref']) && isEvidence(e['evidence']);
};

export function createTaskRecord(id: string, objectiveRef: string): CortexEngineResult<TaskRecord> {
  if (!text(id) || !text(objectiveRef)) return bad('A task record needs a plain id and an objective reference.');
  return { ok: true, value: Object.freeze({ id, objectiveRef, events: Object.freeze([]), status: 'OPEN' as const }) } as CortexEngineResult<TaskRecord>;
}

export function appendEvent(record: TaskRecord, event: TaskEventInput): CortexEngineResult<TaskRecord> {
  if (!isEvent(event)) return bad('A task event needs a known phase, a code, a reference and its evidence.');
  if (record.status !== 'OPEN') return bad('This task record is closed.');
  if (record.events.length >= MAX_TASK_EVENTS) return bad('This task record is full.');
  const lastReal = [...record.events].reverse().find((e) => e.phase !== 'STOPPED');
  if (event.phase !== 'STOPPED' && lastReal !== undefined && PHASE_ORDER[event.phase] < PHASE_ORDER[lastReal.phase]) return bad('A task never goes back to an earlier phase.');
  const status = event.phase === 'STOPPED' ? 'STOPPED' : event.phase === 'REPORTED' ? 'DONE' : 'OPEN';
  const next: TaskEvent = Object.freeze({ seq: record.events.length + 1, phase: event.phase, code: event.code, ref: event.ref, evidence: event.evidence });
  return { ok: true, value: Object.freeze({ ...record, events: Object.freeze([...record.events, next]), status }) } as CortexEngineResult<TaskRecord>;
}

/** Write-ahead: say what is about to happen. The event gets the next sequence number of its record, which the caller passes back to walCommit. */
export function walBegin(journal: Journal, recordId: string, objectiveRef: string, seq: number, event: TaskEventInput): CortexEngineResult<Journal> {
  if (!text(recordId) || !text(objectiveRef) || !Number.isInteger(seq) || seq < 1 || !isEvent(event)) return bad('A journal intent needs a record id, an objective, a sequence number and a valid event.');
  return { ok: true, value: Object.freeze([...journal, Object.freeze({ kind: 'INTENT' as const, recordId, objectiveRef, seq, event })]) } as CortexEngineResult<Journal>;
}
export function walCommit(journal: Journal, recordId: string, objectiveRef: string, seq: number): CortexEngineResult<Journal> {
  const intended = journal.some((e) => e.kind === 'INTENT' && e.recordId === recordId && e.seq === seq);
  if (!intended) return bad('A commit needs an intent written before it.');
  return { ok: true, value: Object.freeze([...journal, Object.freeze({ kind: 'COMMIT' as const, recordId, objectiveRef, seq })]) } as CortexEngineResult<Journal>;
}

export interface UnfinishedStep { readonly recordId: string; readonly seq: number; readonly phase: TaskPhase }
export interface ResumeResult { readonly records: readonly TaskRecord[]; readonly unfinished: readonly UnfinishedStep[]; readonly damaged: number }

/** Rebuilds every record from COMMITTED events only. An INTENT without a COMMIT is reported, never applied. */
export function resumeFromJournal(journal: Journal): ResumeResult {
  const intents = new Map<string, TaskEventInput>();
  const order: string[] = [];
  const objective = new Map<string, string>();
  const records = new Map<string, TaskRecord>();
  let damaged = 0;
  const key = (recordId: string, seq: number): string => recordId + '\u0000' + seq;
  for (const entry of journal) {
    if (!order.includes(entry.recordId)) { order.push(entry.recordId); objective.set(entry.recordId, entry.objectiveRef); }
    if (entry.kind === 'INTENT') { if (entry.event === undefined) damaged++; else intents.set(key(entry.recordId, entry.seq), entry.event); continue; }
    const event = intents.get(key(entry.recordId, entry.seq));
    if (event === undefined) { damaged++; continue; }
    let record = records.get(entry.recordId);
    if (record === undefined) { const made = createTaskRecord(entry.recordId, objective.get(entry.recordId) ?? ''); if (!made.ok) { damaged++; continue; } record = made.value; }
    if (entry.seq !== record.events.length + 1) { damaged++; continue; }
    const next = appendEvent(record, event);
    if (!next.ok) { damaged++; continue; }
    records.set(entry.recordId, next.value);
    intents.delete(key(entry.recordId, entry.seq));
  }
  const unfinished: UnfinishedStep[] = [];
  for (const [k, event] of intents) { const parts = k.split('\u0000'); unfinished.push({ recordId: parts[0] ?? '', seq: Number(parts[1]), phase: event.phase }); }
  return { records: order.flatMap((id) => { const r = records.get(id); return r === undefined ? [] : [r]; }), unfinished, damaged };
}

export function packJournal(journal: Journal): string { return packText(JSON.stringify(journal)); }
/** Returns null for anything damaged or not shaped like a journal; never throws and never returns a partly read journal. */
export function unpackJournal(stored: string): Journal | null {
  try {
    const raw = unpackText(stored);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const out: JournalEntry[] = [];
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) return null;
      const e = item as Record<string, unknown>;
      if ((e['kind'] !== 'INTENT' && e['kind'] !== 'COMMIT') || !text(e['recordId']) || !text(e['objectiveRef']) || typeof e['seq'] !== 'number' || !Number.isInteger(e['seq']) || e['seq'] < 1) return null;
      if (e['kind'] === 'INTENT') { if (!isEvent(e['event'])) return null; out.push({ kind: 'INTENT', recordId: e['recordId'], objectiveRef: e['objectiveRef'], seq: e['seq'], event: e['event'] }); }
      else out.push({ kind: 'COMMIT', recordId: e['recordId'], objectiveRef: e['objectiveRef'], seq: e['seq'] });
    }
    return Object.freeze(out);
  } catch { return null; }
}

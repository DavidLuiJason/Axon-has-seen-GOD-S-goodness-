// S1 (D56): task record, write-ahead journal, Protocol One skeleton. Pure; records only.
import { createTaskRecord, appendEvent, walBegin, walCommit, resumeFromJournal, packJournal, unpackJournal, MAX_TASK_EVENTS, type Journal, type TaskEventInput, type TaskRecord } from '../src/brain/mind/task/taskRecord.ts';
import { startProtocolOne, recordStage, protocolOneSummary } from '../src/brain/mind/task/protocolOne.ts';

let checks = 0;
const check = (ok: boolean, label: string): void => { checks++; if (!ok) throw new Error('FAIL: ' + label); };
const ev = (phase: TaskEventInput['phase'], code = 'C', ref = 'r'): TaskEventInput => ({ phase, code, ref, evidence: 'OBSERVED' });
const must = <T>(r: { ok: boolean; value?: T }): T => { if (!r.ok) throw new Error('FAIL: expected ok'); return r.value as T; };

const rec0 = must(createTaskRecord('t1', 'obj1'));
check(rec0.status === 'OPEN' && rec0.events.length === 0, 'a new record is open and empty');
check(!createTaskRecord('', 'o').ok && !createTaskRecord('t', ' ').ok && !createTaskRecord('x'.repeat(201), 'o').ok, 'blank or oversized ids are refused');
let rec: TaskRecord = rec0;
for (const phase of ['RECEIVED', 'UNDERSTOOD', 'PLANNED', 'CHECKED', 'FORESEEN', 'ACTED', 'ACTED', 'VERIFIED'] as const) rec = must(appendEvent(rec, ev(phase)));
check(rec.events.length === 8 && rec.events.every((e, i) => e.seq === i + 1), 'events are numbered in order, the same phase may repeat');
check(!appendEvent(rec, ev('PLANNED')).ok, 'a task never goes back to an earlier phase');
check(!appendEvent(rec, { phase: 'NOPE' as never, code: 'c', ref: 'r', evidence: 'OBSERVED' }).ok && !appendEvent(rec, { phase: 'ACTED', code: '', ref: 'r', evidence: 'OBSERVED' }).ok && !appendEvent(rec, { phase: 'ACTED', code: 'c', ref: 'r', evidence: 'GUESSED' as never }).ok, 'unknown phase, blank code, unknown evidence are refused');
const done = must(appendEvent(rec, ev('REPORTED')));
check(done.status === 'DONE' && !appendEvent(done, ev('REPORTED')).ok, 'REPORTED closes the record');
const stopped = must(appendEvent(rec, ev('STOPPED')));
check(stopped.status === 'STOPPED' && !appendEvent(stopped, ev('ACTED')).ok, 'STOPPED closes the record from anywhere');
check(rec0.events.length === 0 && rec.events.length === 8, 'earlier records are never changed');
let full: TaskRecord = rec0; let refused = 0;
for (let i = 0; i < MAX_TASK_EVENTS + 5; i++) { const r = appendEvent(full, ev('ACTED')); if (r.ok) full = r.value; else refused++; }
check(full.events.length === MAX_TASK_EVENTS && refused === 5, 'a record holds at most the named maximum');

// Write-ahead journal and resume.
let j: Journal = [];
const step = (recordId: string, objective: string, seq: number, event: TaskEventInput, commit: boolean): void => {
  j = must(walBegin(j, recordId, objective, seq, event));
  if (commit) j = must(walCommit(j, recordId, objective, seq));
};
step('a', 'oa', 1, ev('RECEIVED'), true); step('a', 'oa', 2, ev('UNDERSTOOD'), true); step('b', 'ob', 1, ev('RECEIVED'), true); step('a', 'oa', 3, ev('ACTED'), false);
const resumed = resumeFromJournal(j);
check(resumed.records.length === 2 && resumed.records[0]!.id === 'a' && resumed.records[0]!.events.length === 2, 'only committed events are replayed');
check(resumed.unfinished.length === 1 && resumed.unfinished[0]!.recordId === 'a' && resumed.unfinished[0]!.seq === 3 && resumed.unfinished[0]!.phase === 'ACTED', 'an intent without a commit is reported, not applied');
check(resumed.damaged === 0, 'a clean journal has no damaged entries');
check(!walCommit(j, 'zzz', 'o', 1).ok && !walBegin(j, '', 'o', 1, ev('ACTED')).ok && !walBegin(j, 'a', 'o', 0, ev('ACTED')).ok, 'a commit needs an intent; bad intents are refused');
const gap = resumeFromJournal(must(walCommit(must(walBegin([], 'g', 'og', 2, ev('ACTED'))), 'g', 'og', 2)));
check(gap.records.length === 0 && gap.damaged === 1, 'a committed event with a missing earlier one is damaged, not applied');
const packed = packJournal(j);
const back = unpackJournal(packed);
check(back !== null && JSON.stringify(back) === JSON.stringify(j), 'the packed journal reads back exactly');
check(JSON.stringify(resumeFromJournal(back!)) === JSON.stringify(resumed), 'resume gives the same answer after pack and unpack');
check(unpackJournal('not a journal') === null && unpackJournal('{"a":1}') === null && unpackJournal('[1]') === null && unpackJournal('') === null, 'damaged or foreign storage reads as null');
let cutThrew = false; try { unpackJournal(packed.slice(0, packed.length - 3)); } catch { cutThrew = true; }
check(!cutThrew, 'a cut packed journal never throws');
check(unpackJournal(JSON.stringify([{ kind: 'INTENT', recordId: 'a', objectiveRef: 'o', seq: 1, event: { phase: 'BAD', code: 'c', ref: 'r', evidence: 'OBSERVED' } }])) === null, 'an entry with an unknown phase makes the whole journal unreadable');

// Protocol One skeleton.
let run = must(startProtocolOne('p1', 'obj'));
run = must(recordStage(run, 'RECEIVED', 'IN', 'r', 'OBSERVED')); run = must(recordStage(run, 'PLANNED', 'PL', 'r', 'INFERRED')); run = must(recordStage(run, 'ACTED', 'AC', 'r', 'OBSERVED'));
const s = protocolOneSummary(run);
check(s.reached === 'ACTED' && s.skipped.join(',') === 'UNDERSTOOD,CHECKED,FORESEEN' && !s.complete && !s.stopped, 'the summary names the stages never recorded');
check(protocolOneSummary(must(startProtocolOne('p2', 'o'))).reached === null, 'an empty run has reached nothing');
const fin = must(recordStage(must(recordStage(run, 'VERIFIED', 'V', 'r', 'OBSERVED')), 'REPORTED', 'R', 'r', 'OBSERVED'));
check(protocolOneSummary(fin).complete && protocolOneSummary(must(recordStage(run, 'STOPPED', 'S', 'r', 'OBSERVED'))).stopped, 'complete and stopped are reported');
const frozen = Object.freeze(rec);
check(JSON.stringify(appendEvent(frozen, ev('REPORTED'))) === JSON.stringify(appendEvent(frozen, ev('REPORTED'))), 'same input, same answer');
console.log(`S1 task record + journal + Protocol One passed ${checks} checks`);

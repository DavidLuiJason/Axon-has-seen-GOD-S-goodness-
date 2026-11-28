// D0: tests for the owner's decisions of 2026-11-26: (a) a clash between rules is spoken, strictest wins; (b) the OTHERS council seat:
// reversible = done and told afterwards, hard to undo = asked first; (c) thought notes are readable, bounded, in memory only.
import { resolveRuleVotes, plainConflictNote } from '../src/brain/mind/judgment/permissionTie.ts';
import { reviewProposal } from '../src/brain/mind/judgment/council.ts';
import type { Proposal } from '../src/brain/mind/judgment/council.ts';
import { judgeProposal } from '../src/brain/mind/judgment/judge.ts';
import { plainCouncilNote } from '../src/brain/mind/orchestrator/councilGate.ts';
import { createThoughtLog, renderThought } from '../src/brain/mind/orchestrator/thoughtNotes.ts';
import { tapCortex } from '../src/brain/mind/orchestrator/cortexTap.ts';
let checks = 0;
const ok = (c: unknown, label: string): void => { checks++; if (!c) throw new Error('FAIL: ' + label); };

// ---- (a) tie rule
const perms = ['ALLOW', 'ASK', 'NEVER'] as const;
const rank = { ALLOW: 0, ASK: 1, NEVER: 2 } as const;
for (const a of perms) for (const b of perms) for (const c of perms) {
  const r = resolveRuleVotes([{ source: 'rule A', state: a }, { source: 'rule B', state: b }, { source: 'rule C', state: c }]);
  const strictest = [a, b, c].reduce((x, y) => (rank[y] > rank[x] ? y : x));
  ok(r.ok && r.value.state === strictest, `tie ${a}/${b}/${c}: strictest wins`);
  ok(r.ok && (r.value.conflict === null) === (a === b && b === c), `tie ${a}/${b}/${c}: a clash is reported, agreement is not`);
  ok(r.ok && (r.value.conflict === null || (r.value.conflict.followed === strictest && r.value.conflict.votes.length === 3)), `tie ${a}/${b}/${c}: the clash lists every vote`);
}
const one = resolveRuleVotes([{ source: 'the Charter', state: 'ALLOW' }]);
ok(one.ok && one.value.state === 'ALLOW' && one.value.conflict === null, 'one rule alone is no clash');
const none = resolveRuleVotes([]);
ok(none.ok && none.value.state === 'NEVER' && none.value.conflict === null, 'no rule at all: nobody allowed it, so NEVER');
ok(!resolveRuleVotes([{ source: '', state: 'ALLOW' }]).ok && !resolveRuleVotes([{ source: 'x', state: 'MAYBE' as never }]).ok && !resolveRuleVotes('no' as never).ok, 'bad votes are refused');
const clash = resolveRuleVotes([{ source: 'the owner rule', state: 'ALLOW' }, { source: 'the safety rule', state: 'NEVER' }]);
const note = clash.ok && clash.value.conflict ? plainConflictNote('Send message', clash.value.conflict) : '';
ok(note.includes('the owner rule says ALLOW') && note.includes('the safety rule says NEVER') && note.includes('strictest') && note.includes('NEVER') && note.includes('Tell me which rule should win'), 'the clash note names both rules and the one followed');
// the tap: a clash is recorded in the tap, and the strictest permission changes the shadow decision
const base = { turnId: 'tie', toolId: 'cap1', missingText: false, recheck: 'PASSED', judgment: null } as const;
const quiet = tapCortex(base);
ok(quiet.ok && quiet.value.ruleConflict === undefined && quiet.value.kind === 'RUN', 'no votes: the tap behaves as before');
const clashTap = tapCortex({ ...base, ruleVotes: [{ source: 'a', state: 'ALLOW' }, { source: 'b', state: 'NEVER' }] });
ok(clashTap.ok && typeof clashTap.value.ruleConflict === 'string' && clashTap.value.kind !== 'RUN', 'a NEVER vote stops CORTEX from running the tool and the clash is recorded');
const askTap = tapCortex({ ...base, ruleVotes: [{ source: 'a', state: 'ALLOW' }, { source: 'b', state: 'ASK' }] });
ok(askTap.ok && askTap.value.ruleConflict !== undefined && askTap.value.kind !== 'RUN', 'an ASK vote also stops a silent run');
const agreeTap = tapCortex({ ...base, ruleVotes: [{ source: 'a', state: 'ALLOW' }, { source: 'b', state: 'ALLOW' }] });
ok(agreeTap.ok && agreeTap.value.ruleConflict === undefined && agreeTap.value.kind === 'RUN', 'agreeing ALLOW votes run as before and report no clash');

// ---- (b) OTHERS seat
const prop = (over: Partial<Proposal>): Proposal => ({ id: 'p', actionKind: 'SEND', reversible: true, affectsOthers: true, interpretation: 'HIGH', evidence: 'VERIFIED', permission: 'ALLOW', departsFromStatedGoal: false, missingInputs: [], undefinedTerms: [], dependenciesMet: true, costOfDoingNothing: 'NONE', ...over });
const rev = judgeProposal(prop({}));
ok(rev.ok && rev.value.verdict === 'PROCEED_WITH_WARNING' && rev.value.notifyAfter && rev.value.flags.some((f) => f.seat === 'OTHERS' && f.next === 'PROCEED'), 'reversible and affects others: done, owner told afterwards');
const revNote = rev.ok ? plainCouncilNote(rev.value, 'send-message') : null;
ok(revNote !== null && revNote.startsWith('Please read: I went ahead with send-message') && revNote.includes('other people'), 'the afterwards note draws attention in plain words');
const hard = judgeProposal(prop({ reversible: false }));
ok(hard.ok && hard.value.verdict === 'ASK' && hard.value.flags.some((f) => f.seat === 'OTHERS' && f.next === 'ASK') && !hard.value.notifyAfter, 'hard to undo and affects others: asked first');
const mine = judgeProposal(prop({ affectsOthers: false }));
ok(mine.ok && mine.value.verdict === 'PROCEED' && !mine.value.notifyAfter && !mine.value.flags.some((f) => f.seat === 'OTHERS'), 'only the owner is affected: no OTHERS flag');
const readOthers = reviewProposal(prop({ actionKind: 'READ', reversible: false }));
ok(readOthers.ok && readOthers.value.some((f) => f.seat === 'OTHERS' && f.severity === 'MEDIUM'), 'reading someone else\u2019s data is noted (told afterwards), not blocked');
const never = judgeProposal(prop({ permission: 'NEVER' }));
ok(never.ok && never.value.verdict === 'STOP' && !never.value.notifyAfter, 'NEVER still stops, whatever the OTHERS seat says');
const ask = judgeProposal(prop({ permission: 'ASK' }));
ok(ask.ok && ask.value.verdict === 'ASK' && !ask.value.notifyAfter, 'a permission of ASK is still asked');

const otherWarn = judgeProposal(prop({ affectsOthers: false, actionKind: 'WRITE', evidence: 'INFERRED' }));
ok(otherWarn.ok && otherWarn.value.verdict === 'PROCEED_WITH_WARNING' && !otherWarn.value.notifyAfter, 'a warning that is not about other people does not claim other people were affected');
const badVotesTap = tapCortex({ ...base, ruleVotes: [{ source: '', state: 'ALLOW' }] });
ok(badVotesTap.ok && badVotesTap.value.kind !== 'RUN', 'unreadable rule votes never let a tool run (treated as NEVER)');

// ---- (c) thought notes
const log = createThoughtLog();
for (let i = 1; i <= 30; i++) log.add({ turn: i, mode: 'shadow', request: 'x'.repeat(500), toolId: 'text-counter', repair: null, dialogue: 'none', recheck: 'PASSED', judgment: rev.ok ? rev.value : null, cortex: null, replyChanged: false, problems: i === 30 ? ['one thing'] : [] });
ok(log.list().length === 20 && log.list()[0]!.turn === 11 && log.list()[0]!.request.length === 200, 'the log keeps the last 20 turns and cuts long requests');
const text = renderThought(log.list()[19]!);
ok(text.includes('Turn 30') && text.includes('Tool found: text-counter') && text.includes('Council verdict: PROCEED_WITH_WARNING') && text.includes('told afterwards') && text.includes('OTHERS (MEDIUM)') && text.includes('Problems noticed:') && text.includes('one thing'), 'the note shows only recorded facts, in plain lines');
ok(!renderThought({ turn: 1, mode: 'off', request: '', toolId: '', repair: null, dialogue: 'none', recheck: null, judgment: null, cortex: null, replyChanged: false, problems: [] }).includes('Council verdict'), 'no council, no council line (nothing is invented)');
log.clear(); ok(log.list().length === 0, 'the log can be cleared');
console.log('ownerDecisionsD0: ' + checks + ' checks; 0 failed');

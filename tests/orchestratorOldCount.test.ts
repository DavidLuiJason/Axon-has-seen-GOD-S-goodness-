// D57 (S0 flow 6): the old text handler (source local-rules) also answers counting requests; the orchestrator rechecks those answers as the text counter.
import { createOrchestrator } from '../src/brain/mind/orchestrator/orchestrator.ts';

let n = 0;
function check(ok: unknown, label: string): void { n++; if (!ok) throw new Error('FAIL: ' + label); }
const tail = '\n\nRan as task task-1: COMPLETED in 1 ms, from your exact input.';
const counts = (words: number): string => 'Words: ' + words + '\nCharacters: 11 (10 without spaces)\nLetters: 10\nLines: 1' + tail;
const make = (mode: 'shadow' | 'on', content: string, source = 'local-rules') =>
  createOrchestrator({ askWithTrace: async () => ({ reply: { content, source }, trace: {} }) } as never, { mode });
const ask = (o: ReturnType<typeof make>, text: string) => o.ask({ text, place: 'chat' });
const QUOTED = 'count words in "hello world"';

{ // O1 a correct old-handler count is rechecked and passes; the reply is the brain's own
  const r = await ask(make('on', counts(2)), QUOTED);
  check(r.orchestration.verification !== null && r.orchestration.verification.toolId === 'text-counter', 'O1 the old count is rechecked as the text counter');
  check(r.orchestration.verification !== null && r.orchestration.verification.report.overall !== 'FAILED', 'O1b a correct count does not fail');
  check(!r.orchestration.replyChanged && r.reply.source === 'local-rules' && r.reply.content === counts(2), 'O1c the reply is untouched');
}
{ // O2 a wrong count: on holds it back and says so; shadow records the failure and never changes the reply
  const on = await ask(make('on', counts(9)), QUOTED);
  check(on.orchestration.verification !== null && on.orchestration.verification.report.overall === 'FAILED', 'O2 a wrong count fails the recheck');
  check(on.orchestration.replyChanged && on.reply.source === 'orchestrator:verify' && !on.reply.content.includes('Words: 9'), 'O2b on: the wrong count is not shown');
  const sh = await ask(make('shadow', counts(9)), QUOTED);
  check(sh.orchestration.verification !== null && sh.orchestration.verification.report.overall === 'FAILED' && !sh.orchestration.replyChanged && sh.reply.content === counts(9), 'O2c shadow: failure recorded, reply unchanged');
}
{ // O3 not an old count: a local-rules answer without the counting shape is never rechecked
  const noTail = await ask(make('on', 'Words: 2\nCharacters: 11 (10 without spaces)\nLetters: 10\nLines: 1'), QUOTED);
  check(noTail.orchestration.verification === null && !noTail.orchestration.replyChanged, 'O3 no "Ran as task" line: not treated as an old count');
  const chat = await ask(make('on', 'Hello!'), 'hi');
  check(chat.orchestration.verification === null && chat.orchestration.cortex === undefined && !chat.orchestration.replyChanged, 'O3b a greeting is untouched and never tapped');
  const other = await ask(make('on', counts(2), 'foundation'), QUOTED);
  check(other.orchestration.verification === null, 'O3c only the local-rules source is read as an old count');
}
{ // O4 no quote: the whole message is recounted; a mismatch is "unclear", never a blocked reply
  const same = await ask(make('on', counts(2)), 'hello world');
  check(same.orchestration.verification !== null && same.orchestration.verification.report.overall !== 'FAILED' && same.orchestration.verification.note === 'recounted from the whole message' && !same.orchestration.replyChanged, 'O4 no quote, matching whole message: recounted from the whole message, not blocked');
  const diff = await ask(make('on', counts(9)), 'hello world');
  check(!diff.orchestration.replyChanged && diff.reply.content === counts(9), 'O4b no quote, mismatch: unclear, the reply is not blocked');
}
{ // O5 the CORTEX tap records the turn as the text counter in shadow, without changing the reply
  const r = await ask(make('shadow', counts(2)), QUOTED);
  check(r.orchestration.cortex !== undefined && r.orchestration.cortex.capabilityId === 'text-counter' && r.reply.content === counts(2), 'O5 shadow tap sees the text counter; reply unchanged');
}
console.log('orchestratorOldCount: ' + n + ' checks; 0 failed');

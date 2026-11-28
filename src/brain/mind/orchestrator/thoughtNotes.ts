// THOUGHT NOTES (owner decision 2026-11-26): the shadow work is not shown in the chat, but the owner can open it and copy it, the way a
// "thinking" panel works in other assistants. This module only RECORDS what the orchestrator actually saw and decided in a turn and
// turns it into plain readable text. It invents nothing: every line comes from a recorded field.
// The notes hold the owner's own request text, so they live in memory only: never saved to the phone, never sent to an outside AI.
import type { Judgment } from '../judgment/judge.ts';
import type { CortexTap } from './cortexTap.ts';

export type ThoughtNote = {
  readonly turn: number;
  readonly mode: string;
  readonly request: string;
  readonly toolId: string;
  readonly repair: string | null;
  readonly dialogue: string;
  readonly recheck: string | null;
  readonly judgment: Judgment | null;
  readonly cortex: CortexTap | null;
  readonly replyChanged: boolean;
  readonly problems: readonly string[];
};

const MAX_NOTES = 20;
const MAX_REQUEST = 200;

export function createThoughtLog() {
  const notes: ThoughtNote[] = [];
  return {
    add(note: ThoughtNote): void {
      notes.push({ ...note, request: note.request.slice(0, MAX_REQUEST) });
      while (notes.length > MAX_NOTES) notes.shift();
    },
    list: (): readonly ThoughtNote[] => notes.slice(),
    clear: (): void => { notes.length = 0; },
  };
}

/** Plain text, one fact per line, ready to copy. */
export function renderThought(n: ThoughtNote): string {
  const lines: string[] = [];
  lines.push('Turn ' + n.turn + ' (mode: ' + n.mode + ')');
  lines.push('Your request: ' + (n.request.length > 0 ? n.request : '(empty)'));
  lines.push('Tool found: ' + (n.toolId.length > 0 ? n.toolId : 'none'));
  if (n.repair !== null) lines.push('Request repair: ' + n.repair);
  lines.push('Dialogue: ' + n.dialogue);
  if (n.recheck !== null) lines.push('Independent re-check of the answer: ' + n.recheck);
  if (n.judgment !== null) {
    lines.push('Council verdict: ' + n.judgment.verdict + (n.judgment.notifyAfter ? ' (done first, you are told afterwards because other people may be affected)' : ''));
    for (const f of n.judgment.flags) lines.push('  - ' + f.seat + ' (' + f.severity + '): ' + f.concern);
  }
  if (n.cortex !== null) {
    lines.push('CORTEX (shadow, changes nothing) would have: ' + n.cortex.kind + (n.cortex.capabilityId ? ' ' + n.cortex.capabilityId : '') + '; the brain did: ' + n.cortex.brainDid + '; ' + (n.cortex.agrees ? 'they agree' : 'they DISAGREE'));
    if (n.cortex.reasonCodes.length > 0) lines.push('  reasons: ' + n.cortex.reasonCodes.join(', '));
    if (n.cortex.ruleConflict) lines.push('  rule clash: ' + n.cortex.ruleConflict);
  }
  lines.push('Reply changed: ' + (n.replyChanged ? 'yes' : 'no'));
  if (n.problems.length > 0) { lines.push('Problems noticed:'); for (const p of n.problems) lines.push('  - ' + p); }
  return lines.join('\n');
}

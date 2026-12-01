/** S16 (D84, 2026-12-01): the pipeline placeholder notes tell the truth. States stay as they were; only the words changed. */
import { readFile } from 'node:fs/promises';
import { createMind, createLegacyExecutor } from '../src/brain/mind/index.ts';
import { createStages } from '../src/brain/mind/stages.ts';
import type { MindContext } from '../src/brain/mind/index.ts';
import type { BrainProvider, BrainReply, BrainRequest, SourceStatus } from '../src/brain/types.ts';
import { NOTE_DIALOGUE_NOT_HERE, NOTE_PLANNING_NOT_HERE, NOTE_VERIFICATION_NOT_HERE, NOTE_RESPONSE_PASSED, NOTE_RESOLUTION_NO_ANALYSIS, NOTE_RESOLUTION_NO_MEANING } from '../src/brain/mind/stageLabels.ts';

let n = 0;
function check(ok: unknown, label: string): void { n++; if (!ok) throw new Error('FAIL: ' + label); }
const provider = (id: string): BrainProvider => ({ id, label: id, status: (): SourceStatus => ({ id, label: id, ready: true, note: '' }), holdsConversation: () => false, handle: async (_r: BrainRequest): Promise<BrainReply | null> => ({ content: 'ok', source: id }) });

const brain = createMind({ providers: [provider('p')], fallback: provider('f'), now: () => 1 });
const entries = (await brain.askWithTrace({ text: 'hello there', place: 'chat' })).trace.entries;
const at = (stage: string) => entries.find((e) => e.stage === stage)!;
check(at('planning').state === 'not-built' && at('planning').note === NOTE_PLANNING_NOT_HERE, 'L1 planning keeps its state and says it runs in the orchestrator');
check(at('verification').state === 'not-built' && at('verification').note === NOTE_VERIFICATION_NOT_HERE, 'L2 verification keeps its state and says the orchestrator re-checks');
check(at('dialogue').state === 'ran', 'L3a the created brain attaches a dialogue state, so its dialogue stage runs (unchanged)');
const bare = createStages(createLegacyExecutor([provider('p')], provider('f')), () => 1, () => 'u');
const noHost = await bare.find((s) => s.id === 'dialogue')!.run({ utterance: { id: 'u', text: 'hi', place: 'chat', at: 1 }, entries: [] } as MindContext);
check(noHost.entries[0]!.state === 'not-built' && noHost.entries[0]!.note === NOTE_DIALOGUE_NOT_HERE, 'L3 a pipeline with no dialogue host says where the state is kept');
check(at('response').state === 'passed-through' && at('response').note === NOTE_RESPONSE_PASSED, 'L4 response is passed through and says no response plan is made here');
check(at('resolution').state === 'not-built' && (at('resolution').note === NOTE_RESOLUTION_NO_ANALYSIS || at('resolution').note === NOTE_RESOLUTION_NO_MEANING), 'L5 a resolution that could not run says "not run" and why');
check(entries.map((e) => e.stage).join() === 'intake,reading,analysis,meaning,resolution,dialogue,planning,execution,verification,response', 'L6 the stage order is unchanged');

const notes = [NOTE_DIALOGUE_NOT_HERE, NOTE_PLANNING_NOT_HERE, NOTE_VERIFICATION_NOT_HERE, NOTE_RESPONSE_PASSED, NOTE_RESOLUTION_NO_ANALYSIS, NOTE_RESOLUTION_NO_MEANING];
check(notes.every((t) => t.indexOf('arrives in B') < 0 && t.indexOf('B1') < 0 && t.indexOf('B5') < 0 && t.indexOf('B6') < 0), 'L7 no note promises a build step that was never going to land in this pipeline');
check(new Set(notes).size === notes.length, 'L8 every placeholder has its own words');
const source = await readFile(new URL('../src/brain/mind/stages.ts', import.meta.url), 'utf8');
check(source.indexOf('arrives in B') < 0 && source.indexOf("'not built:") < 0 && source.indexOf('B1 passes') < 0, 'L9 stages.ts keeps none of the old note texts');
console.log('stageLabelsS16: ' + n + ' checks; 0 failed');

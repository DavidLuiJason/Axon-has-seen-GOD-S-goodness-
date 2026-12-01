// Director D321 (2026-12-01): S3 finish (real Charter reader + sync SHA-256), S5 (A1 bound to real knowledge slots), S7 (A2 real dictionary relations).
// Uses the REAL dictionary files in public/dictionary/en. Typed data only; no phrase lists.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sha256Sync } from '../src/brain/syncSha256.ts';
import { readShadowCharter } from '../src/brain/appCharterFacts.ts';
import { defaultCharter, charterHash } from '../src/mind/charter/charter.ts';
import { signCharter } from '../src/mind/charter/change.ts';
import { serializeCharter } from '../src/mind/charter/charterView.ts';
import { CHARTER_KEY } from '../src/mind/charter/charterStore.ts';
import { Dictionary } from '../src/brain/dictionary/dictionary.ts';
import { createDictionarySlot } from '../src/brain/knowledge/dictionarySlot.ts';
import { gatherKnowledge } from '../src/brain/mind/cortex/adapters/cortexA1Knowledge.ts';
import { bindKnowledgeSources, createKnowledgeLookup, dictionaryKnowledgeSource, DICTIONARY_SOURCE_ID } from '../src/brain/mind/cortex/adapters/cortexA1RealSources.ts';
import { loadDictionaryRelations, wordOfRef, refOfWord, DICTIONARY_LINK_TYPES } from '../src/brain/mind/cortex/adapters/cortexA2RealRelations.ts';
import { chooseMethods } from '../src/brain/mind/cortex/adapters/cortexA2MethodsRelations.ts';
import { buildTapInput } from '../src/brain/mind/orchestrator/cortexTap.ts';
import { createAppShadowFeeds } from '../src/brain/appShadowFeeds.ts';
import { LIVE_TASKS } from '../src/tools/runners/liveSwitches.ts';
import { buildCortexInput, type CortexInput } from '../src/brain/mind/cortex/cortexTypes.ts';

let checks = 0;
const ok = (c: unknown, label: string): void => { checks++; if (!c) throw new Error('FAIL: ' + label); };
const node = (t: string): string => createHash('sha256').update(t, 'utf8').digest('hex');

// ---- sync SHA-256
ok(sha256Sync('') === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'H1 empty string vector');
ok(sha256Sync('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'H2 abc vector');
ok(sha256Sync('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq') === '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1', 'H3 two-block vector');
let seed = 12345; const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
const alphabet = ['a', 'Z', '0', ' ', '\n', 'é', 'ß', '漢', '😀', '{', '"'];
let agree = true;
for (let i = 0; i < 1000; i++) { let s = ''; const len = i < 140 ? i : rnd() % 300; for (let j = 0; j < len; j++) s += alphabet[rnd() % alphabet.length]; if (sha256Sync(s) !== node(s)) agree = false; }
ok(agree, 'H4 1000 generated strings (lengths 0..139 cover every padding boundary, then random) equal Node crypto');

// ---- real Charter reader
const mem = (init: Record<string, string> = {}): any => { const m = new Map(Object.entries(init)); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
const none = readShadowCharter(null, sha256Sync);
ok(none.status === 'no-storage' && none.integrityOk === true, 'C1 no storage: stand-in, said so in status');
const empty = readShadowCharter(mem(), sha256Sync);
ok(empty.status === 'built-in' && empty.integrityOk === true && empty.charter.version === defaultCharter().version, 'C2 nothing stored: the built-in default, integrity ok');
const base = defaultCharter();
const signed = signCharter(base, { by: 'owner', actionHash: charterHash(base, sha256Sync), issuedAt: '2026-12-01T00:00:00Z', expiresAt: '2026-12-02T00:00:00Z', token: 'tok1' } as any, sha256Sync, { now: '2026-12-01T00:10:00Z', usedTokens: new Set() });
ok((signed as any).ok === true, 'C3 fixture: a signed Charter can be made (' + JSON.stringify((signed as any).error) + ')');
const text = (serializeCharter((signed as any).value) as any).text as string;
const good = readShadowCharter(mem({ [CHARTER_KEY]: text }), sha256Sync);
ok(good.status === 'signed' && good.integrityOk === true, 'C4 a signed stored Charter is read and trusted');
const forged = text.replace('"signedAt"', '"signedAt"'); // same text must still verify
ok(readShadowCharter(mem({ [CHARTER_KEY]: forged }), sha256Sync).status === 'signed', 'C5 same text, same result');
const tampered = JSON.parse(text); tampered.name = (tampered.name ?? 'x') + ' changed'; tampered.owner = 'someone else';
const t1 = readShadowCharter(mem({ [CHARTER_KEY]: JSON.stringify(tampered) }), sha256Sync);
ok(t1.status === 'untrusted' && t1.integrityOk === false, 'C6 a tampered Charter is untrusted, integrity false');
ok(readShadowCharter(mem({ [CHARTER_KEY]: 'not json' }), sha256Sync).integrityOk === false, 'C7 unreadable text is untrusted');
const boom: any = { getItem: () => { throw new Error('x'); }, setItem() {}, removeItem() {} };
ok(readShadowCharter(boom, sha256Sync).status === 'untrusted', 'C8 a storage that throws is untrusted, never absent');
ok(readShadowCharter(mem({ [CHARTER_KEY]: text }), () => { throw new Error('h'); }).integrityOk === false, 'C9 a failing hash means no trust');

// ---- real dictionary
const folder = 'public/dictionary/en';
const dict = await Dictionary.open({ read: async (p: string) => readFileSync(`${folder}/${p}`, 'utf8'), hash: sha256Sync });
ok(dict.info !== undefined, 'D0 the real dictionary opens with the sync hash checking every file');
const slot = createDictionarySlot(async () => dict);

// ---- S5
function inputFor(word: string, refs: readonly string[]): CortexInput {
  const raw: any = buildTapInput({ turnId: 't', toolId: 'cap1', missingText: false, recheck: 'PASSED', judgment: null });
  raw.objective.clauses[0].meaning.conceptRefs = refs;
  raw.objective.clauses[0].meaning.allowedSubgoalRefs = ['cap1'];
  raw.objective.clauses[0].targetRef = word;
  raw.objective.clauses[0].meaning.successTest.targetRef = word;
  const b: any = buildCortexInput(raw);
  if (!b.ok) throw new Error('fixture invalid: ' + b.error + ' ' + b.message);
  return b.value;
}
const admitted = bindKnowledgeSources([dictionaryKnowledgeSource(slot, true)]);
ok(admitted.bindings.length === 1 && admitted.bindings[0]!.trace.evidence === 'VERIFIED' && admitted.bindings[0]!.sourceId === DICTIONARY_SOURCE_ID, 'K1 an admitted dictionary binds as VERIFIED');
const unadmitted = bindKnowledgeSources([dictionaryKnowledgeSource(slot, false)]);
ok(unadmitted.bindings[0]!.trace.evidence === 'UNKNOWN' && unadmitted.bindings[0]!.trace.code === 'UNADMITTED_SOURCE', 'K2 an unadmitted source binds as UNKNOWN');
const dup = bindKnowledgeSources([dictionaryKnowledgeSource(slot, true), dictionaryKnowledgeSource(slot, true), { sourceId: '', kind: 'NOTES', slot, admitted: true } as any, { sourceId: 'n', kind: 'BOGUS', slot, admitted: true } as any, null as any]);
ok(dup.bindings.length === 1 && dup.rejected.length === 4 && dup.rejected.some((r) => r.endsWith('DUPLICATE_SOURCE_ID')), 'K3 duplicates and bad inputs are rejected and reported, the first stays');
const real = await gatherKnowledge(inputFor('dog', ['KNOWLEDGE_DICTIONARY']), createKnowledgeLookup([dictionaryKnowledgeSource(slot, true)]));
ok(real.input.knowledgeHits.length === 1 && real.failures.length === 0 && real.input.knowledgeHits[0]!.truth === 'VERIFIED' && real.input.knowledgeHits[0]!.sourceId === DICTIONARY_SOURCE_ID, 'K4 the REAL dictionary answers "dog" through A1: one VERIFIED hit');
const miss = await gatherKnowledge(inputFor('qzxwvk', ['KNOWLEDGE_DICTIONARY']), createKnowledgeLookup([dictionaryKnowledgeSource(slot, true)]));
ok(miss.input.knowledgeHits.length === 0, 'K5 a word the dictionary does not hold gives no hit');
const noadm = await gatherKnowledge(inputFor('dog', ['KNOWLEDGE_DICTIONARY']), createKnowledgeLookup([dictionaryKnowledgeSource(slot, false)]));
ok(noadm.input.knowledgeHits.length === 0 && noadm.failures.some((f) => f.endsWith('UNVERIFIED_KNOWLEDGE_SOURCE')), 'K6 an unadmitted dictionary adds no hit and says why');
const noneNeeded = await gatherKnowledge(inputFor('dog', []), createKnowledgeLookup([dictionaryKnowledgeSource(slot, true)]));
ok(noneNeeded.input.knowledgeHits.length === 0 && noneNeeded.failures.length === 0, 'K7 a clause that needs no knowledge looks nothing up');
const notesMissing = await gatherKnowledge(inputFor('dog', ['KNOWLEDGE_NOTES']), createKnowledgeLookup([dictionaryKnowledgeSource(slot, true)]));
ok(notesMissing.input.knowledgeHits.length === 0, 'K8 notes are asked for but no notes source is bound: no hit, nothing invented');

// ---- S7
const loaded = await loadDictionaryRelations(dict, { seeds: ['dog'], sourceId: DICTIONARY_SOURCE_ID, admitted: true, maxDepth: 3, maxWords: 40 });
const dogEdges = loaded.source.relationsFrom('word:dog');
ok(loaded.wordsLoaded >= 2 && loaded.wordsFailed === 0 && loaded.edgeCount > 0, 'R1 the real dictionary gives a graph for "dog"');
ok(dogEdges.some((e) => e.type === 'HYPERNYM') && dogEdges.every((e) => e.fromRef === 'word:dog' && e.evidence === 'VERIFIED' && e.sourceRef === DICTIONARY_SOURCE_ID), 'R2 "dog" has hypernym edges, all from word:dog, VERIFIED, sourced');
const hyper = dogEdges.find((e) => e.type === 'HYPERNYM')!;
ok(loaded.source.relationsFrom(hyper.toRef).length > 0, 'R3 breadth-first: a hypernym of "dog" was loaded too');
ok(loaded.source.relationsFrom('tool:text-counter').length === 0 && loaded.source.relationsFrom('word:qzxwvk').length === 0, 'R4 a non-word reference and an unknown word have no edges');
const types = new Set<string>(); for (const e of dogEdges) types.add(e.type);
ok(![...types].some((t) => t === 'GROUP' || t === 'CORRELATION'), 'R5 a dictionary never yields GROUP or CORRELATION');
ok(Object.keys(DICTIONARY_LINK_TYPES).length === 9 && DICTIONARY_LINK_TYPES['entails'] === undefined && DICTIONARY_LINK_TYPES['mero_part'] === undefined, 'R6 the link table is closed: entails and mero_* are not mapped');
const small = await loadDictionaryRelations(dict, { seeds: ['dog'], sourceId: 's', admitted: true, maxWords: 1 });
ok(small.wordsLoaded === 1 && small.truncated === true && small.source.relationsFrom(hyper.toRef).length === 0, 'R7 the word cap truncates and says so');
const reported = await loadDictionaryRelations(dict, { seeds: ['dog'], sourceId: 's', admitted: false, maxWords: 1 });
ok(reported.source.relationsFrom('word:dog').every((e) => e.evidence === 'REPORTED'), 'R8 an unadmitted source gives REPORTED edges');
const flaky = await loadDictionaryRelations({ relations: async (w: string) => { if (w === 'dog') throw new Error('x'); return []; } }, { seeds: ['dog', 'cat'], sourceId: 's', admitted: true });
ok(flaky.wordsFailed === 1 && flaky.wordsLoaded === 1, 'R9 a word that fails to load is counted, never thrown');
const capped = await loadDictionaryRelations(dict, { seeds: ['dog'], sourceId: 's', admitted: true, maxWords: 1, maxEdgesPerWord: 1 });
ok(capped.source.relationsFrom('word:dog').length === 1, 'R10 the per-word edge cap holds');
ok(wordOfRef('word:Dog ') === 'dog' && wordOfRef('dog') === null && wordOfRef('word:') === null && refOfWord(' Dog') === 'word:dog', 'R11 reference helpers');
// through adapter A2 with the real source. FINDING pinned here: A2 uses the literal concept ref RELATION_CATEGORY as the category node, so no
// real graph can link a task to it until a meaning producer (S6) supplies a real category reference. A2 must still run cleanly on the real source.
const a2in = inputFor('word:dog', ['RELATION_CATEGORY']);
const a2 = chooseMethods(a2in, { relationSource: loaded.source });
ok(a2.methods.length === 1 && a2.input.candidateCapabilities.length === a2in.candidateCapabilities.length, 'R12 A2 runs on the real source without error and invents no candidate');
ok(loaded.source.relationsFrom('RELATION_CATEGORY').length === 0, 'R13 FINDING pinned: the placeholder category ref has no edges in the real graph (needs S6)');

// ---- the collector really READS the stored Charter (S3 finish)
const liveIds = Object.keys(LIVE_TASKS);
const permsOf = (feedsFn: ReturnType<typeof createAppShadowFeeds>): string => liveIds.map((id) => JSON.stringify(feedsFn({ turnId: 't', toolId: id, missingText: false }).capabilityView?.permissions ?? null)).join('|');
const standIn = permsOf(createAppShadowFeeds({ charter: defaultCharter(), integrityOk: true }));
(globalThis as any).window = { localStorage: mem() };
ok(permsOf(createAppShadowFeeds()) === standIn, 'W1 nothing stored: the collector gives exactly the old stand-in result');
(globalThis as any).window = { localStorage: mem({ [CHARTER_KEY]: text }) };
ok(permsOf(createAppShadowFeeds()) === standIn, 'W2 a stored signed copy of the default rules gives the same result');
(globalThis as any).window = { localStorage: mem({ [CHARTER_KEY]: 'not json' }) };
const untrustedPerms = permsOf(createAppShadowFeeds());
ok(untrustedPerms !== standIn && untrustedPerms.includes('NEVER'), 'W3 an untrusted stored Charter changes what the view says (effects become NEVER)');
ok(permsOf(createAppShadowFeeds({ charter: defaultCharter(), integrityOk: true })) === standIn, 'W4 a Charter the caller passes still wins over the store');
delete (globalThis as any).window;
console.log('cortexRealSourcesD321: ' + checks + ' checks; 0 failed');

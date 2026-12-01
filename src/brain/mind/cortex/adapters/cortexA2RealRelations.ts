/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Director D321 (2026-12-01), S7: the REAL relation source for CORTEX adapter A2 (cortexA2MethodsRelations.ts), from the dictionary's word links.
 * relationsFrom() is synchronous, the dictionary is asynchronous: so the graph is PRELOADED, bounded, from seed words (breadth first, a word cap,
 * an edge cap per word), and the source then answers from memory. A reference is `word:<headword>`; any other reference has no edges.
 * Only links that mean what the reasoner's type means are mapped (one closed table). NOT mapped, on purpose: the part-of links pointing the other
 * way (they would need reversed edges), entailment, attribute, derivation. CORRELATION and GROUP are never produced by a dictionary.
 * Evidence is VERIFIED only when the caller says the source was admitted (FL15), else REPORTED. A word that fails to load is counted, never thrown.
 */
import type { RelationEdge, RelationSource, RelationType } from '../relationReasoner.ts';
import type { EvidenceLabel } from '../cortexTypes.ts';
import type { SenseRelations } from '../../../dictionary/types.ts';

export const WORD_REF_PREFIX = 'word:';
/** Dictionary link name -> relation type. The ONE table; an unlisted link is not used. */
export const DICTIONARY_LINK_TYPES: Readonly<Record<string, RelationType>> = Object.freeze({
  hypernym: 'HYPERNYM', hyponym: 'HYPONYM', similar: 'SIMILAR',
  holo_part: 'PART_OF', holo_member: 'PART_OF', holo_substance: 'PART_OF',
  causes: 'CAUSE', domain_topic: 'DOMAIN', antonym: 'ANTONYM',
});

export interface RelationReader { relations(word: string): Promise<readonly (readonly SenseRelations[])[]> }
export interface RelationLoadOptions {
  readonly seeds: readonly string[];
  readonly sourceId: string;
  readonly admitted: boolean;
  readonly maxDepth?: number;
  readonly maxWords?: number;
  readonly maxEdgesPerWord?: number;
}
export interface RelationLoadResult {
  readonly source: RelationSource;
  readonly wordsLoaded: number;
  readonly wordsFailed: number;
  readonly edgeCount: number;
  readonly truncated: boolean;
}

export const refOfWord = (word: string): string => WORD_REF_PREFIX + word.trim().toLowerCase();
export function wordOfRef(ref: string): string | null {
  if (typeof ref !== 'string' || !ref.startsWith(WORD_REF_PREFIX)) return null;
  const word = ref.slice(WORD_REF_PREFIX.length).trim().toLowerCase();
  return word.length === 0 ? null : word;
}

function edgesOfWord(word: string, rows: readonly (readonly SenseRelations[])[], sourceId: string, evidence: EvidenceLabel, cap: number): RelationEdge[] {
  const out: RelationEdge[] = [];
  const seen = new Set<string>();
  const from = refOfWord(word);
  for (const entry of rows) for (const sense of entry) {
    for (const map of [sense.relations, sense.sense_relations]) {
      if (map === undefined) continue;
      for (const name of Object.keys(map).sort()) {
        if (!Object.prototype.hasOwnProperty.call(DICTIONARY_LINK_TYPES, name)) continue;
        const type = DICTIONARY_LINK_TYPES[name]!;
        for (const target of map[name] ?? []) {
          if (typeof target !== 'string' || target.trim().length === 0) continue;
          const to = refOfWord(target);
          const id = `rel:${from}>${type}>${to}`;
          if (seen.has(id) || out.length >= cap) continue;
          seen.add(id);
          out.push({ id, fromRef: from, toRef: to, type, evidence, sourceRef: sourceId,
            trace: { id: `cx-a2-edge:${from}>${type}>${to}`, stage: 'OPTION_GENERATOR', code: 'DICTIONARY_RELATION', sourceRef: sourceId, evidence } });
        }
      }
    }
  }
  return out;
}

export async function loadDictionaryRelations(reader: RelationReader, options: RelationLoadOptions): Promise<RelationLoadResult> {
  const maxDepth = Number.isInteger(options.maxDepth) && options.maxDepth! > 0 ? Math.min(options.maxDepth!, 6) : 3;
  const maxWords = Number.isInteger(options.maxWords) && options.maxWords! > 0 ? Math.min(options.maxWords!, 200) : 60;
  const cap = Number.isInteger(options.maxEdgesPerWord) && options.maxEdgesPerWord! > 0 ? Math.min(options.maxEdgesPerWord!, 200) : 40;
  const evidence: EvidenceLabel = options.admitted === true ? 'VERIFIED' : 'REPORTED';
  const graph = new Map<string, readonly RelationEdge[]>();
  const queue: { word: string; depth: number }[] = [];
  const queued = new Set<string>();
  for (const seed of Array.isArray(options.seeds) ? options.seeds : []) {
    const word = typeof seed === 'string' ? (wordOfRef(seed) ?? seed.trim().toLowerCase()) : '';
    if (word.length > 0 && !queued.has(word)) { queued.add(word); queue.push({ word, depth: 0 }); }
  }
  let loaded = 0, failed = 0, edgeCount = 0, index = 0;
  while (index < queue.length && loaded + failed < maxWords) {
    const { word, depth } = queue[index++]!;
    try {
      const edges = edgesOfWord(word, await reader.relations(word), options.sourceId, evidence, cap);
      loaded++;
      graph.set(refOfWord(word), Object.freeze(edges));
      edgeCount += edges.length;
      if (depth < maxDepth) for (const edge of edges) {
        const next = wordOfRef(edge.toRef)!;
        if (!queued.has(next)) { queued.add(next); queue.push({ word: next, depth: depth + 1 }); }
      }
    } catch { failed++; }
  }
  const source: RelationSource = { relationsFrom: (ref: string) => graph.get(ref) ?? [] };
  return { source, wordsLoaded: loaded, wordsFailed: failed, edgeCount, truncated: index < queue.length };
}

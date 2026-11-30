// D56 completion of CG-2: case 6, real-graph integration, 300-graph property check against an independent brute force.
import { buildForesightAdvice, type ForesightInput, type ForesightItem } from '../src/brain/mind/cortex/adapters/cortexS8ForesightAdapter.ts';
import { buildTaskGraph, type WorkItemProposal } from '../src/brain/mind/cortex/taskGraph.ts';
import type { TraceEntry } from '../src/brain/mind/cortex/cortexTypes.ts';

let checks = 0;
const assert = (v: unknown, l: string): asserts v => { checks++; if (!v) throw new Error('FAIL ' + l); };
const it = (id: string, deps: string[] = [], rev: ForesightItem['reversibility'] = 'REVERSIBLE', state: ForesightItem['state'] = 'NOT_STARTED'): ForesightItem => ({ id, capabilityId: id, dependencies: deps, reversibility: rev, state });
const trace = (id: string): TraceEntry => ({ id, stage: 'INPUT', code: 'TASK_ITEM', sourceRef: id, evidence: 'OBSERVED' });
const test = (id: string, target: string) => ({ id, targetRef: target, operator: 'EQUALS' as const, expected: true, trace: trace('s-' + id) });
const proposal = (id: string, deps: string[], output: string, rev: WorkItemProposal['reversibility'] = 'REVERSIBLE', reported: WorkItemProposal['reportedState'] = 'NOT_STARTED'): WorkItemProposal => ({
  id, parentId: null, clauseRef: 'c', inputs: [], outputs: [output], dependencies: deps, acceptanceTest: test(id, output), capabilityId: 'cap-' + id,
  reversibility: rev, reportedState: reported, startable: true, foundationRank: 0, trace: trace('p-' + id),
});

// Case 6: six independent items, search cut short at 200 nodes.
const six = buildForesightAdvice({ objectiveId: 'o', items: [1, 2, 3, 4, 5, 6].map((n) => it('I' + n)), maxNodes: 200 });
assert(six.ok && six.value.status === 'PLAN_FOUND' && six.value.bestOrder.join(',') === 'I1,I2,I3,I4,I5,I6', 'case6 order');
assert(six.ok && six.value.costOnBest === 6 && six.value.chainsConsidered === 72 && six.value.goalChains === 72 && six.value.nodes === 201 && !six.value.complete, 'case6 counts');
assert(six.ok && six.value.codes.includes('SEARCH_INCOMPLETE'), 'case6 incomplete code');

// BLOCKED rule: waiting on a dependency is not blocked from outside; a free BLOCKED item is.
const waiting = buildForesightAdvice({ objectiveId: 'o', items: [it('A'), it('B', ['A'], 'REVERSIBLE', 'BLOCKED')] });
assert(waiting.ok && waiting.value.status === 'PLAN_FOUND' && waiting.value.bestOrder.join(',') === 'A,B' && !waiting.value.codes.includes('BLOCKED_ITEMS'), 'waiting item is plannable');
const outside = buildForesightAdvice({ objectiveId: 'o', items: [it('A', [], 'REVERSIBLE', 'BLOCKED'), it('B', ['A'])] });
assert(outside.ok && outside.value.status === 'NO_PLAN' && outside.value.codes.includes('BLOCKED_ITEMS'), 'outside block stays blocked');

// Integration with the real task graph: B waits on A, so the graph calls B BLOCKED; the plan must still be found.
const graph = buildTaskGraph({ objectiveId: 'obj', objectiveRef: 'ref', clauseRefs: ['c'], successTest: test('overall', 'final'), constraintRefs: [], maxSteps: 5, workItems: [proposal('A', [], 'a.out'), proposal('B', ['A'], 'b.out', 'IRREVERSIBLE'), proposal('C', ['B'], 'final')], trace: trace('g') });
assert(graph.ok, 'graph builds');
if (graph.ok) {
  const states = graph.value.items.map((i) => i.state);
  assert(states.includes('BLOCKED') && states.includes('READY'), 'the real graph marks waiting items BLOCKED');
  const mapped = graph.value.items.map((i) => it(i.id, [...i.dependencies], i.reversibility === 'IRREVERSIBLE' ? 'IRREVERSIBLE' : 'REVERSIBLE', i.state));
  const r = buildForesightAdvice({ objectiveId: graph.value.objectiveId, items: mapped, foundationFirstOrder: graph.value.foundationFirstOrder });
  assert(r.ok && r.value.status === 'PLAN_FOUND' && r.value.bestOrder.join(',') === 'A,B,C' && r.value.irreversibleOnBest === 1, 'integration plan');
  assert(r.ok && r.value.foundationAgreement === 'SAME' && r.value.codes.join(',') === 'ORDER_AGREES,PLAN_FOUND', 'integration agrees with foundation order');
}

// Property: 300 seeded random DAGs of up to 5 items against an independent brute force.
let seed = 20261130;
const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
function permutations(xs: readonly string[]): string[][] {
  if (xs.length <= 1) return [[...xs]];
  const out: string[][] = [];
  xs.forEach((x, i) => { for (const rest of permutations([...xs.slice(0, i), ...xs.slice(i + 1)])) out.push([x, ...rest]); });
  return out;
}
let compared = 0;
for (let n = 0; n < 300; n++) {
  const count = 1 + rnd(5);
  const items: ForesightItem[] = [];
  const costs: Record<string, number> = {};
  for (let k = 0; k < count; k++) {
    const id = 'T' + k;
    const deps: string[] = [];
    for (let j = 0; j < k; j++) if (rnd(3) === 0) deps.push('T' + j);
    items.push(it(id, deps, rnd(3) === 0 ? 'IRREVERSIBLE' : 'REVERSIBLE', rnd(5) === 0 ? 'DONE' : 'NOT_STARTED'));
    costs[id] = rnd(4);
  }
  const r = buildForesightAdvice({ objectiveId: 'p', items, costOf: (cap) => costs[cap] });
  assert(r.ok, 'property input is valid');
  if (!r.ok) continue;
  const open = items.filter((i) => i.state !== 'DONE');
  if (open.length === 0) { assert(r.value.status === 'NOTHING_TO_DO', 'property nothing to do'); continue; }
  const openIds = open.map((i) => i.id);
  const valid = permutations(openIds).filter((order) => order.every((id, pos) => items.find((i) => i.id === id)!.dependencies.every((d) => !openIds.includes(d) || order.indexOf(d) < pos)));
  const rank = (order: string[]): [number, number, string] => [order.filter((id) => items.find((i) => i.id === id)!.reversibility === 'IRREVERSIBLE').length, order.reduce((sum, id) => sum + costs[id]!, 0), order.join('>')];
  const sorted = valid.map((order) => ({ order, r: rank(order) })).sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || (a.r[2] < b.r[2] ? -1 : a.r[2] > b.r[2] ? 1 : 0));
  assert(r.value.complete, 'small graphs finish');
  assert(r.value.status === 'PLAN_FOUND' && r.value.goalChains === valid.length, 'property goal chain count equals brute force');
  assert(r.value.bestOrder.join(',') === sorted[0]!.order.join(','), 'property best order equals brute force');
  assert(r.value.irreversibleOnBest === sorted[0]!.r[0] && r.value.costOnBest === sorted[0]!.r[1], 'property irreversible count and cost');
  compared++;
}
// Survivors from the first mutant round: a foundation order that lists a finished item, and a search that ends in limit chains.
const withDone = buildForesightAdvice({ objectiveId: 'o', items: [it('A', [], 'REVERSIBLE', 'DONE'), it('B', ['A']), it('C', ['B'])], foundationFirstOrder: ['A', 'B', 'C'] });
assert(withDone.ok && withDone.value.foundationAgreement === 'SAME' && withDone.value.codes.includes('ORDER_AGREES'), 'finished items are ignored when comparing with the foundation order');
const shallow = buildForesightAdvice({ objectiveId: 'o', items: [it('A'), it('B', ['A'])], maxDepth: 1 });
assert(shallow.ok && shallow.value.status === 'NO_PLAN' && shallow.value.goalChains === 0 && shallow.value.chainsConsidered >= 1, 'chains cut by depth are not goal chains');
assert(compared > 150, 'the property check compared many graphs');
console.log(`CORTEX S8 adapter D56 completion passed ${checks} checks (${compared} graphs vs brute force)`);

// S2 (D56): directive understanding. The objective it gives the tap equals the one the tap used to invent.
import { buildDirectiveUnderstanding, toObjectiveRef } from '../src/brain/mind/understanding/directiveUnderstanding.ts';
import { buildTapInput, tapCortex } from '../src/brain/mind/orchestrator/cortexTap.ts';

let checks = 0;
const check = (ok: boolean, label: string): void => { checks++; if (!ok) throw new Error('FAIL: ' + label); };
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const recheckValues = ['PASSED', 'FAILED', 'NONE'] as const;
let compared = 0;
for (const toolId of ['', 'text-counter', 'case-converter', 'x']) for (const missingText of [false, true]) for (const recheck of recheckValues) {
  const turnId = 'turn-' + toolId + String(missingText);
  const u = buildDirectiveUnderstanding({ turnId, toolId, missingSlots: missingText ? ['text'] : [] });
  check(u.ok, 'builds for ' + toolId);
  if (!u.ok) continue;
  const objective = toObjectiveRef(u.value);
  const input = { turnId, toolId, missingText, recheck, judgment: null };
  const synthetic = buildTapInput(input) as { objective: unknown };
  check(same(objective, synthetic.objective), 'the real objective equals the invented one: ' + toolId + ' ' + missingText);
  const withReal = tapCortex({ ...input, objective });
  const without = tapCortex(input);
  check(withReal.ok && without.ok && same(withReal, without), 'the tap result is identical with the real objective: ' + toolId + ' ' + missingText);
  check(same(buildTapInput({ ...input, objective }), buildTapInput(input)), 'the whole tap input is identical');
  compared++;
}
check(compared === 24, 'all combinations compared');
const u1 = buildDirectiveUnderstanding({ turnId: 't', toolId: '', missingSlots: [] });
check(u1.ok && u1.value.clauses[0]!.kind === 'NO_TOOL' && u1.value.clauses[0]!.targetRef === 'result:tool', 'no tool gives a NO_TOOL clause');
const u2 = buildDirectiveUnderstanding({ turnId: 't', toolId: 'a', missingSlots: ['text'] });
check(u2.ok && u2.value.clauses[0]!.kind === 'TOOL_REQUEST' && u2.value.clauses[0]!.missingSlots.join() === 'text' && u2.value.source === 'BRAIN_RESOLUTION', 'a tool clause records its missing slot');
check(!buildDirectiveUnderstanding({ turnId: '', toolId: 'a', missingSlots: [] }).ok && !buildDirectiveUnderstanding({ turnId: 't', toolId: 'a', missingSlots: [''] }).ok && !buildDirectiveUnderstanding(null as never).ok && !buildDirectiveUnderstanding({ turnId: 't', toolId: 5 as never, missingSlots: [] }).ok && !buildDirectiveUnderstanding({ turnId: 't', toolId: 'a', missingSlots: 'x' as never }).ok, 'bad facts are refused, never thrown');
const frozen = Object.freeze({ turnId: 't', toolId: 'a', missingSlots: Object.freeze(['text']) });
check(same(buildDirectiveUnderstanding(frozen), buildDirectiveUnderstanding(frozen)), 'pure: same facts, same answer');
console.log(`S2 directive understanding passed ${checks} checks`);

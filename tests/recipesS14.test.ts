/** S14 level 1 (D84, 2026-12-01): composed recipes over the REAL protocol registry. Nothing new is created; the strictest step rules. */
import { EXISTING_PROTOCOLS, createProtocolRegistry } from '../src/brain/mind/protocol/protocolRegistry.ts';
import type { ProtocolDefinition } from '../src/brain/mind/protocol/protocolContract.ts';
import { validateRecipe, recipeDefinition, approveRecipe, packRecipes, unpackRecipes, MAX_STEPS, type RecipeCatalog, type Recipe, type ComposedRecipe } from '../src/brain/mind/protocol/recipes.ts';

let n = 0;
function check(ok: unknown, label: string): void { n++; if (!ok) throw new Error('FAIL: ' + label); }
const registry = createProtocolRegistry(Object.values(EXISTING_PROTOCOLS));
const toolTable: Record<string, { sideEffects: 'NONE' | 'LOCAL_REVERSIBLE' | 'LOCAL_PERSISTENT' | 'EXTERNAL' | 'IRREVERSIBLE'; needsPermission: boolean }> = {
  'text-counter': { sideEffects: 'NONE', needsPermission: false }, 'case-converter': { sideEffects: 'NONE', needsPermission: false },
  'file-saver': { sideEffects: 'LOCAL_PERSISTENT', needsPermission: false }, 'mailer': { sideEffects: 'EXTERNAL', needsPermission: false }, 'shredder': { sideEffects: 'IRREVERSIBLE', needsPermission: true },
};
const catalog: RecipeCatalog = { protocol: (id) => registry.get(id), tool: (id) => Object.prototype.hasOwnProperty.call(toolTable, id) ? toolTable[id]! : null };
const recipe = (steps: unknown, over: Record<string, unknown> = {}) => ({ id: 'recipe.count-then-upper', name: 'count-then-upper', version: 1, steps, ...over });
const tool = (id: string) => ({ kind: 'TOOL', id });
const proto = (id: string) => ({ kind: 'PROTOCOL', id });
const ok = (v: unknown, c: RecipeCatalog = catalog): ComposedRecipe => { const r = validateRecipe(v, c); check(r.ok, 'expected a valid recipe'); return (r as { ok: true; value: ComposedRecipe }).value; };
const err = (v: unknown, c: RecipeCatalog = catalog): string => { const r = validateRecipe(v, c); return r.ok ? 'OK' : r.error + '@' + r.at; };

// ---- a good recipe, and the strictest step rules
const plain = ok(recipe([tool('text-counter'), tool('case-converter')]));
check(plain.sideEffects === 'NONE' && !plain.needsPermission && plain.recipe.steps.length === 2, 'A1 two harmless tools make a harmless recipe');
check(ok(recipe([tool('text-counter'), tool('file-saver')])).sideEffects === 'LOCAL_PERSISTENT', 'A2 the recipe takes the WORST side effect of its steps');
const sends = ok(recipe([tool('text-counter'), tool('mailer')]));
check(sends.sideEffects === 'EXTERNAL' && sends.needsPermission, 'A3 an external step makes the recipe need permission, even if the step did not declare it');
const shreds = ok(recipe([tool('mailer'), tool('shredder')]));
check(shreds.sideEffects === 'IRREVERSIBLE' && shreds.needsPermission, 'A4 an irreversible step rules the whole recipe');
check(ok(recipe([proto('cortex.objectiveFrame'), tool('text-counter')])).sideEffects === 'NONE', 'A5 a protocol step and a tool step compose');
const withAdapter = ok(recipe([proto('cortex.adapter.knowledge'), tool('text-counter')]));
check(withAdapter.sideEffects === 'EXTERNAL' && withAdapter.needsPermission, 'A6 the knowledge adapter (declared EXTERNAL, needs permission) makes its recipe the same');
check(ok(recipe([tool('text-counter'), tool('case-converter')], { name: 'x' })).recipe.name === 'x', 'A7 the name is taken as given when it is a plain token');

// ---- refusals, each with its step number
check(err('x') === 'NOT_OBJECT@-1' && err(null) === 'NOT_OBJECT@-1' && err([]) === 'NOT_OBJECT@-1', 'E1 not an object');
check(err({ ...recipe([tool('text-counter'), tool('case-converter')]), extra: 1 }) === 'UNKNOWN_FIELD@-1', 'E2 an extra field is refused');
check(err(recipe([tool('text-counter'), tool('case-converter')], { id: 'count' })) === 'INVALID_ID@-1' && err(recipe([tool('text-counter'), tool('case-converter')], { id: 'recipe.' })) === 'INVALID_ID@-1' && err(recipe([tool('text-counter'), tool('case-converter')], { id: 'recipe.a b' })) === 'INVALID_ID@-1', 'E3 the id must be recipe. plus a plain token');
check(err(recipe([tool('text-counter'), tool('case-converter')], { name: 'has space' })) === 'INVALID_NAME@-1' && err(recipe([tool('text-counter'), tool('case-converter')], { name: '' })) === 'INVALID_NAME@-1', 'E4 the name must be a plain token');
check(err(recipe([tool('text-counter'), tool('case-converter')], { version: 0 })) === 'INVALID_VERSION@-1' && err(recipe([tool('text-counter'), tool('case-converter')], { version: 1.5 })) === 'INVALID_VERSION@-1', 'E5 the version is a whole number from 1');
check(err(recipe([tool('text-counter')])) === 'TOO_FEW_STEPS@-1' && err(recipe('no')) === 'TOO_FEW_STEPS@-1', 'E6 one step is not a recipe');
check(err(recipe(Array.from({ length: MAX_STEPS + 1 }, (_, i) => tool('t' + i)))) === 'TOO_MANY_STEPS@-1', 'E7 more than eight steps is refused');
check(err(recipe([tool('text-counter'), { kind: 'TOOL' }])) === 'INVALID_STEP@1' && err(recipe([tool('text-counter'), { kind: 'MAGIC', id: 'x' }])) === 'INVALID_STEP@1' && err(recipe([tool('text-counter'), { kind: 'TOOL', id: 'x', extra: 1 }])) === 'INVALID_STEP@1' && err(recipe([tool('text-counter'), 'case-converter'])) === 'INVALID_STEP@1', 'E8 a malformed step is refused with its number');
check(err(recipe([tool('text-counter'), tool('no-such-tool')])) === 'UNKNOWN_STEP@1' && err(recipe([proto('no.such'), tool('text-counter')])) === 'UNKNOWN_STEP@0', 'E9 a step the catalog does not know is refused');
check(err(recipe([tool('text-counter'), tool('text-counter')])) === 'DUPLICATE_STEP@1', 'E10 the same step twice is refused (a loop is not a recipe)');
check(err(recipe([tool('text-counter'), proto('recipe.other')])) === 'STEP_IS_RECIPE@1' && err(recipe([tool('recipe.other'), tool('text-counter')])) === 'STEP_IS_RECIPE@0', 'E11 a recipe inside a recipe is refused (no nesting, so no cycle)');
check(err(recipe([proto('council.CRITIC'), tool('text-counter')])) === 'STEP_OWNED_BY_COUNCIL@0' && err(recipe([tool('text-counter'), proto('council.OTHERS')])) === 'STEP_OWNED_BY_COUNCIL@1', 'E12 only the Council convenes its seats: they cannot be composed');
const gone = (lifecycle: ProtocolDefinition['lifecycle']): RecipeCatalog => ({ ...catalog, protocol: (id) => id === 'cortex.askPolicy' ? { ...EXISTING_PROTOCOLS['cortexAskPolicy']!, lifecycle } : registry.get(id) });
check(err(recipe([proto('cortex.askPolicy'), tool('text-counter')]), gone('DEPRECATED')) === 'STEP_NOT_AVAILABLE@0' && err(recipe([proto('cortex.askPolicy'), tool('text-counter')]), gone('DISABLED')) === 'STEP_NOT_AVAILABLE@0' && err(recipe([proto('cortex.askPolicy'), tool('text-counter')]), gone('RETIRED')) === 'STEP_NOT_AVAILABLE@0', 'E13 a deprecated, disabled or retired protocol is refused');
check(err(recipe([proto('cortex.askPolicy'), tool('text-counter')]), gone('REGISTERED')) === 'OK' && err(recipe([proto('cortex.askPolicy'), tool('text-counter')]), gone('AVAILABLE')) === 'OK', 'E14 registered and available protocols are fine');
check(err(recipe([tool('text-counter'), tool('case-converter')]), null as never) === 'BAD_CATALOG@-1' && err(recipe([tool('text-counter'), tool('case-converter')]), { protocol: 1 } as never) === 'BAD_CATALOG@-1', 'E15 a broken catalog is refused');
const bad = { ...catalog, tool: (id: string) => id === 'x1' ? ({ sideEffects: 'SPOOKY', needsPermission: false } as never) : catalog.tool(id) };
check(err(recipe([tool('x1'), tool('text-counter')]), bad) === 'INVALID_STEP@0', 'E16 a tool fact outside the contract is refused');
check(err(recipe([tool('text-counter'), tool('case-converter')]), { ...catalog, tool: () => { throw new Error('boom'); } }) === 'NOT_OBJECT@-1', 'E17 a catalog that throws is refused, never thrown');

// ---- registering, and the owner's yes
const def = recipeDefinition(sends)!;
check(def.lifecycle === 'REGISTERED' && def.ownerSystem === 'OTHER' && def.kind === 'ACTION' && def.sideEffects === 'EXTERNAL' && def.needsPermission && def.id === 'recipe.count-then-upper', 'G1 an unapproved recipe is only REGISTERED, owned by OTHER');
const combined = createProtocolRegistry([...Object.values(EXISTING_PROTOCOLS), def]);
check(combined.errors.length === 0 && combined.get('recipe.count-then-upper') !== null && combined.facets('recipe.count-then-upper').registered === 'YES' && combined.facets('recipe.count-then-upper').available === 'UNKNOWN', 'G2 the registry takes the recipe; it is registered but not known to be available');
check(combined.list({ ownerSystem: 'OTHER' }).length === 1 && combined.list({ ownerSystem: 'COUNCIL' }).length === 9, 'G3 recipes are listed apart from the nine Council seats');
const yes = { recipeId: 'recipe.count-then-upper', version: 1, ownerApproved: true };
check(approveRecipe(sends, yes)!.lifecycle === 'VALIDATED', 'G4 the owner yes for this id and version gives VALIDATED');
check(approveRecipe(sends, yes)!.lifecycle !== ('AVAILABLE' as string), 'G5 a yes never gives AVAILABLE');
check(approveRecipe(sends, { ...yes, ownerApproved: false }) === null && approveRecipe(sends, { ...yes, version: 2 }) === null && approveRecipe(sends, { ...yes, recipeId: 'recipe.other' }) === null && approveRecipe(sends, null as never) === null && approveRecipe(sends, { ...yes, ownerApproved: 'yes' as never }) === null, 'G6 a no, another id, another version or junk changes nothing');
check(Object.isFrozen(def) && Object.isFrozen(plain) && Object.isFrozen(plain.recipe.steps), 'G7 results are frozen');

// ---- keeping recipes in user data
const recipes: Recipe[] = [plain.recipe, sends.recipe, shreds.recipe];
const packed = packRecipes(recipes);
const back = unpackRecipes(packed, catalog);
check(typeof packed === 'string' && !back.damaged && back.valid.length === 3 && back.stale.length === 0 && back.valid[1]!.sideEffects === 'EXTERNAL', 'P1 recipes come back identical and their effects are recomputed');
const shrunk: RecipeCatalog = { ...catalog, tool: (id) => id === 'mailer' ? null : catalog.tool(id) };
const afterLoss = unpackRecipes(packed, shrunk);
check(afterLoss.valid.length === 1 && afterLoss.stale.length === 2 && afterLoss.stale[0]!.error === 'UNKNOWN_STEP', 'P2 a recipe whose step has gone is reported stale and not returned as valid');
const worse: RecipeCatalog = { ...catalog, tool: (id) => id === 'text-counter' ? { sideEffects: 'IRREVERSIBLE', needsPermission: true } : catalog.tool(id) };
check(unpackRecipes(packed, worse).valid.every((r) => r.needsPermission) , 'P3 a step that became risky makes the stored recipe risky on the next read');
check(unpackRecipes('garbage', catalog).damaged && unpackRecipes('', catalog).damaged, 'P4 a damaged store reads as damaged, never as empty success');
check(!unpackRecipes(packRecipes([]), catalog).damaged && unpackRecipes(packRecipes([]), catalog).valid.length === 0, 'P5 an empty store is empty, not damaged');
console.log('recipesS14: ' + n + ' checks; 0 failed');

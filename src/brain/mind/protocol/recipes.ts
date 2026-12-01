/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * S14 LEVEL 1 (Director D84, 2026-12-01): COMPOSED RECIPES.
 * A recipe is a NAMED, ORDERED list of steps that already exist (registered protocols or live tools). Composing creates no new code, no new ability and no
 * new permission: the recipe is only as strong as its strictest step. Level 2 (a recipe that needs something that does not exist yet) is a PROPOSAL for the
 * owner and is not built here. Rules, all checked by validateRecipe:
 *  - 2 to 8 steps, each a PROTOCOL id or a TOOL id the catalog knows; the same step twice is refused (a loop is not a recipe);
 *  - a step that is a recipe is refused (no nesting in Level 1, so no cycle); a Council seat is refused (only the Council convenes its seats);
 *  - a deprecated, disabled or retired protocol is refused;
 *  - the recipe's side effects are the WORST of its steps; it needs permission if any step does, and always when the worst effect is EXTERNAL or IRREVERSIBLE.
 * A valid recipe is only REGISTERED. The owner's yes (an approval for that recipe id and version) lifts it to VALIDATED, never to AVAILABLE: availability stays
 * a separate fact (live admission, budget, health). Recipes live in user data, packed (N3: AXON never changes its own source). Pure; no message text is read.
 */
import { validateProtocolDefinition, type ProtocolDefinition, type ProtocolSideEffects } from './protocolContract.ts';
import { packText, unpackText } from '../memory/packedText.ts';

export const RECIPE_SOURCE = 'src/brain/mind/protocol/recipes.ts';
export const RECIPE_PREFIX = 'recipe.';
export const MIN_STEPS = 2;
export const MAX_STEPS = 8;

export type RecipeStepKind = 'PROTOCOL' | 'TOOL';
export interface RecipeStep { readonly kind: RecipeStepKind; readonly id: string }
export interface Recipe { readonly id: string; readonly name: string; readonly version: number; readonly steps: readonly RecipeStep[] }
export interface ToolFact { readonly sideEffects: ProtocolSideEffects; readonly needsPermission: boolean }
/** What the composer may look at: the protocol registry and the live tool table, both injected. null means "not there". */
export interface RecipeCatalog { readonly protocol: (id: string) => ProtocolDefinition | null; readonly tool: (id: string) => ToolFact | null }
export interface ComposedRecipe { readonly recipe: Recipe; readonly sideEffects: ProtocolSideEffects; readonly needsPermission: boolean }
export interface OwnerApproval { readonly recipeId: string; readonly version: number; readonly ownerApproved: boolean }
export type RecipeError = 'NOT_OBJECT' | 'UNKNOWN_FIELD' | 'INVALID_ID' | 'INVALID_NAME' | 'INVALID_VERSION' | 'TOO_FEW_STEPS' | 'TOO_MANY_STEPS' | 'INVALID_STEP' | 'UNKNOWN_STEP' |
  'STEP_NOT_AVAILABLE' | 'STEP_OWNED_BY_COUNCIL' | 'STEP_IS_RECIPE' | 'DUPLICATE_STEP' | 'BAD_CATALOG';
export type RecipeResult = { readonly ok: true; readonly value: ComposedRecipe } | { readonly ok: false; readonly error: RecipeError; readonly at: number };

const EFFECT_RANK: Readonly<Record<ProtocolSideEffects, number>> = Object.freeze({ NONE: 0, LOCAL_REVERSIBLE: 1, LOCAL_PERSISTENT: 2, EXTERNAL: 3, IRREVERSIBLE: 4 });
const EFFECT_BY_RANK: Readonly<Record<number, ProtocolSideEffects>> = Object.freeze({ 0: 'NONE', 1: 'LOCAL_REVERSIBLE', 2: 'LOCAL_PERSISTENT', 3: 'EXTERNAL', 4: 'IRREVERSIBLE' });
const GONE: Readonly<Record<string, true>> = Object.freeze({ DEPRECATED: true, DISABLED: true, RETIRED: true });
const KINDS: Readonly<Record<string, true>> = Object.freeze({ PROTOCOL: true, TOOL: true });
const RECIPE_KEYS: Readonly<Record<string, true>> = Object.freeze({ id: true, name: true, version: true, steps: true });
const STEP_KEYS: Readonly<Record<string, true>> = Object.freeze({ kind: true, id: true });
const own = (table: object, key: unknown): boolean => typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const fail = (error: RecipeError, at = -1): RecipeResult => ({ ok: false, error, at });

function isToken(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 80 || value.trim() !== value) return false;
  for (let i = 0; i < value.length; i += 1) {
    const c = value.charCodeAt(i);
    if (!((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 45 || c === 46 || c === 58 || c === 95)) return false;
  }
  return true;
}

/** Check a recipe against the catalog. Never throws; the first problem is returned with the step number it concerns (-1 when it is not about one step). */
export function validateRecipe(value: unknown, catalog: RecipeCatalog): RecipeResult {
  try {
    if (!isRecord(catalog) || typeof catalog.protocol !== 'function' || typeof catalog.tool !== 'function') return fail('BAD_CATALOG');
    if (!isRecord(value)) return fail('NOT_OBJECT');
    if (Object.keys(value).some((k) => !own(RECIPE_KEYS, k))) return fail('UNKNOWN_FIELD');
    if (!isToken(value['id']) || !value['id'].startsWith(RECIPE_PREFIX) || value['id'].length === RECIPE_PREFIX.length) return fail('INVALID_ID');
    if (!isToken(value['name'])) return fail('INVALID_NAME');
    if (typeof value['version'] !== 'number' || !Number.isInteger(value['version']) || value['version'] < 1) return fail('INVALID_VERSION');
    const steps = value['steps'];
    if (!Array.isArray(steps) || steps.length < MIN_STEPS) return fail('TOO_FEW_STEPS');
    if (steps.length > MAX_STEPS) return fail('TOO_MANY_STEPS');
    const seen = new Set<string>();
    const clean: RecipeStep[] = [];
    let worst = 0; let needs = false;
    for (let at = 0; at < steps.length; at += 1) {
      const s: unknown = steps[at];
      if (!isRecord(s) || Object.keys(s).some((k) => !own(STEP_KEYS, k)) || !own(KINDS, s['kind']) || !isToken(s['id'])) return fail('INVALID_STEP', at);
      const kind = s['kind'] as RecipeStepKind; const id = s['id'];
      if (id.startsWith(RECIPE_PREFIX)) return fail('STEP_IS_RECIPE', at);
      const key = kind + '|' + id;
      if (seen.has(key)) return fail('DUPLICATE_STEP', at);
      seen.add(key);
      let effects: ProtocolSideEffects; let permission: boolean;
      if (kind === 'PROTOCOL') {
        const def = catalog.protocol(id);
        if (def === null || def === undefined) return fail('UNKNOWN_STEP', at);
        if (def.ownerSystem === 'COUNCIL') return fail('STEP_OWNED_BY_COUNCIL', at);
        if (own(GONE, def.lifecycle)) return fail('STEP_NOT_AVAILABLE', at);
        effects = def.sideEffects; permission = def.needsPermission;
      } else {
        const fact = catalog.tool(id);
        if (fact === null || fact === undefined) return fail('UNKNOWN_STEP', at);
        effects = fact.sideEffects; permission = fact.needsPermission;
      }
      if (!own(EFFECT_RANK, effects) || typeof permission !== 'boolean') return fail('INVALID_STEP', at);
      if (EFFECT_RANK[effects] > worst) worst = EFFECT_RANK[effects];
      if (permission) needs = true;
      clean.push(Object.freeze({ kind, id }));
    }
    const sideEffects = EFFECT_BY_RANK[worst]!;
    const needsPermission = needs || worst >= EFFECT_RANK.EXTERNAL;
    const recipe: Recipe = Object.freeze({ id: value['id'], name: value['name'], version: value['version'], steps: Object.freeze(clean) });
    return { ok: true, value: Object.freeze({ recipe, sideEffects, needsPermission }) };
  } catch { return fail('NOT_OBJECT'); }
}

function definitionOf(composed: ComposedRecipe, lifecycle: ProtocolDefinition['lifecycle']): ProtocolDefinition | null {
  const checked = validateProtocolDefinition({ id: composed.recipe.id, name: composed.recipe.name, version: composed.recipe.version, kind: 'ACTION', ownerSystem: 'OTHER',
    sourceRef: RECIPE_SOURCE, sideEffects: composed.sideEffects, needsPermission: composed.needsPermission, lifecycle });
  return checked.ok ? checked.value : null;
}
/** The registry entry of a composed recipe that nobody approved yet: REGISTERED only. */
export function recipeDefinition(composed: ComposedRecipe): ProtocolDefinition | null { return definitionOf(composed, 'REGISTERED'); }

/** The owner's yes for THIS recipe id and version lifts it to VALIDATED. Nothing here ever yields AVAILABLE. A yes for another id or version, or a no, changes nothing (null). */
export function approveRecipe(composed: ComposedRecipe, approval: OwnerApproval): ProtocolDefinition | null {
  try {
    if (!isRecord(approval) || approval.ownerApproved !== true || approval.recipeId !== composed.recipe.id || approval.version !== composed.recipe.version) return null;
    return definitionOf(composed, 'VALIDATED');
  } catch { return null; }
}

/** Keep recipes in user data: one packed string. Only the plain recipe is stored; the effects are recomputed from the catalog every time it is read back. */
export function packRecipes(recipes: readonly Recipe[]): string { return packText(JSON.stringify(recipes.map((r) => ({ id: r.id, name: r.name, version: r.version, steps: r.steps.map((s) => ({ kind: s.kind, id: s.id })) })))); }
export interface UnpackedRecipes { readonly valid: readonly ComposedRecipe[]; readonly stale: readonly { readonly id: string; readonly error: RecipeError }[]; readonly damaged: boolean }
/** Read recipes back and CHECK EACH AGAIN against today's catalog: a recipe whose step has since gone is reported stale, never run. */
export function unpackRecipes(stored: string, catalog: RecipeCatalog): UnpackedRecipes {
  const empty: UnpackedRecipes = Object.freeze({ valid: Object.freeze([]), stale: Object.freeze([]), damaged: true });
  try {
    const text = unpackText(stored);
    if (text === null) return empty;
    const list: unknown = JSON.parse(text);
    if (!Array.isArray(list)) return empty;
    const valid: ComposedRecipe[] = []; const stale: { id: string; error: RecipeError }[] = [];
    for (const item of list) {
      const r = validateRecipe(item, catalog);
      if (r.ok) valid.push(r.value);
      else stale.push({ id: isRecord(item) && typeof item['id'] === 'string' ? item['id'] : '', error: r.error });
    }
    return Object.freeze({ valid: Object.freeze(valid), stale: Object.freeze(stale), damaged: false });
  } catch { return empty; }
}

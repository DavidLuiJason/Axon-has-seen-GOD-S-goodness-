/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The one Brain the app uses, with its sources wired in. New sources and new
 * commands are added here and nowhere else.
 */

import { getAxonEngine } from '../kernel/axonEngine';
import { PLANNED_SOURCES } from './brain';
import { createMind, type Mind } from './mind';
import { createFoundation } from './foundation';
import { createUserLexicon, type KeyValueStore, type UserLexicon } from './lexicon';
import { createLocalRules } from './localRules';
import { createDictionaryProvider } from './knowledge/dictionaryProvider';
import { TEXT_COUNT_COMMAND } from './textCountCommand';
import { answerAbilityQuestion, answerRequestFallback, describeAbilities } from './abilities';
import { buildLiveFacts } from './mind/resolve/liveFacts';
import { CATALOG_TOOLS } from '../tools/toolCatalog';
import { LEFT_OUT_TOOL_IDS } from '../tools/leftOutTools';
import { ABILITY_SOURCES, CHAT_ACTION_LINKS } from '../tools/toolFactSources';
import { listCapabilities } from '../capabilities';
import { execute } from '../tools/runners/runnerRegistry';
import { LIVE_CHOICES, LIVE_SAY_DEFAULTS, LIVE_SWITCHES, LIVE_TASKS, STATE_TOOL_IDS } from '../tools/runners/liveSwitches';
import type { RunnerSwitches } from '../tools/runners/runnerRegistry';
import { LANE_GUARDS } from './mind/laneGuards';
import { readSortReverse } from '../tools/runners/sortModeWords';
import type { LaneConfig } from './mind/directLane';
import type { KnowledgeSlot } from './knowledge/slot';
import { createLaneRandom } from './laneRandom';
import { withOrchestrator } from './orchestratedBrain';
import type { OrchestratedBrain, OrchestratorStatus } from './orchestratedBrain';
import { ORCHESTRATOR_MODE, SHADOW_FEEDS } from './orchestratorMode';
import { createAppShadowFeeds } from './appShadowFeeds';
import { normaliseRandomArgs } from '../tools/runners/randomWords';
import { foldCalculatorAngle } from '../tools/runners/calculatorWords';
import { foldDateOperation, foldDateUnit } from '../tools/runners/dateWords';

/** RAND1: the lane's real (secure) random source; it throws only when asked and none exists, and the lane then yields. */
const LANE_RANDOM = createLaneRandom();

export const BRAIN_COMMANDS = [TEXT_COUNT_COMMAND];
const BRAIN_PROVIDERS = [createDictionaryProvider()];
export const BRAIN_PROVIDER_IDS = BRAIN_PROVIDERS.map((provider) => provider.id);

let shared: Mind | null = null;
let sharedLexicon: UserLexicon | null = null;

function phoneStorage(): KeyValueStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The owner's taught meanings (user data, kept on this phone only). */
export function getUserLexicon(): UserLexicon {
  if (!sharedLexicon) sharedLexicon = createUserLexicon(phoneStorage());
  return sharedLexicon;
}

/** LIVE2: the direct lane's wiring (docs/LIVE0_DESIGN.md). Switches come from the one pinned file; the lane yields to the old handler in every case it is not sure about. */
export function buildLaneConfig(switches: RunnerSwitches = LIVE_SWITCHES, guards: typeof LANE_GUARDS = LANE_GUARDS): LaneConfig {
  return {
    isOn: (toolId) => switches[toolId] === 'runner',
    needsState: (toolId) => STATE_TOOL_IDS.includes(toolId),
    guards,
    adjust: (toolId, args, message) => (toolId === 'sort-lines' ? readSortReverse(args, message) : toolId === 'random-picker' ? normaliseRandomArgs(args) : toolId === 'calculator' ? { ...args, angle: foldCalculatorAngle(args.angle) } : toolId === 'date-calculator' ? { ...args, ...(args.operation !== undefined ? { operation: foldDateOperation(args.operation) } : {}), ...(args.unit !== undefined ? { unit: foldDateUnit(args.unit) } : {}) } : args),
    allowDefaults: (toolId) => LIVE_SAY_DEFAULTS.includes(toolId),
    run: (toolId, args, deps) => execute(toolId, args, deps, switches),
    record: async (toolId, args, result) => {
      const link = LIVE_TASKS[toolId];
      if (!link) return null;
      try {
        const engine = getAxonEngine();
        const submitted = await engine.submit(link.actionId, link.input(args, result));
        if (!submitted.ok) return null;
        const done = await engine.whenDone(submitted.task.id);
        if (done.state !== 'COMPLETED') return null;
        const ms = done.startedAt !== undefined && done.endedAt !== undefined ? Math.max(0, done.endedAt - done.startedAt) : 0;
        return { taskId: done.id, line: `Ran as task ${done.id}: ${done.state} in ${ms} ms, from your exact input.` };
      } catch { return null; }
    },
    choicesFor: (toolId) => LIVE_CHOICES[toolId] ?? {},
    toolNameFor: (toolId) => CATALOG_TOOLS.find((tool) => tool.id === toolId)?.name ?? toolId,
    deps: () => ({ now: Date.now(), randomBelow: LANE_RANDOM.randomBelow, random01: LANE_RANDOM.random01 }),
  };
}

/** The one Brain, built fresh. `lane: false` is exactly the brain as it was before LIVE2 (used by the proof test); the app uses `getAxonBrain`. */
export function createAxonBrain(options: { lane: boolean; slot?: KnowledgeSlot; switches?: RunnerSwitches; guards?: typeof LANE_GUARDS } = { lane: true }): Mind {
  const localRules = createLocalRules({
    commands: BRAIN_COMMANDS,
    engine: getAxonEngine(),
    planned: PLANNED_SOURCES,
    lexicon: getUserLexicon(),
    abilities: {
      describe: () => describeAbilities({ lexiconExists: true }),
      answer: answerAbilityQuestion,
    },
  });
  return createMind({ providers: [localRules, ...BRAIN_PROVIDERS], fallback: createFoundation({ abilities: { answerRequestFallback } }), planned: PLANNED_SOURCES, ...(options.slot ? { slot: options.slot } : {}), ...(options.lane ? { lane: buildLaneConfig(options.switches, options.guards) } : {}), liveFacts: () => buildLiveFacts({ catalog: CATALOG_TOOLS, capabilities: listCapabilities(), abilities: ABILITY_SOURCES, leftOut: LEFT_OUT_TOOL_IDS, chatLinks: CHAT_ACTION_LINKS }) });
}

let sharedOrchestrated: OrchestratedBrain | null = null;

/**
 * The brain the real chat uses (JOB 1, D111): the one Mind wrapped by the orchestrator in the mode pinned in orchestratorMode.ts (shadow today:
 * the reply is exactly the Mind's). If the wrapper cannot be built, the plain Mind is used, so the chat never depends on the orchestrator.
 */
function buildSharedBrain(slot?: KnowledgeSlot): void {
  const mind = createAxonBrain({ lane: true, ...(slot ? { slot } : {}) });
  try {
    sharedOrchestrated = withOrchestrator(mind, { mode: ORCHESTRATOR_MODE, storage: phoneStorage(), ...(SHADOW_FEEDS === 'on' ? { shadowFeeds: createAppShadowFeeds() } : {}) });
    shared = sharedOrchestrated;
  } catch {
    sharedOrchestrated = null;
    shared = mind;
  }
}

/**
 * The brain the real chat uses (JOB 1, D111): the one Mind wrapped by the orchestrator in the mode pinned in orchestratorMode.ts (shadow today:
 * the reply is exactly the Mind's). If the wrapper cannot be built, the plain Mind is used, so the chat never depends on the orchestrator.
 */
export function getAxonBrain(): Mind {
  if (!shared) buildSharedBrain();
  return shared as Mind;
}

/** TEST HOOK (JOB 1): rebuilds the shared chat brain exactly as the app builds it, but with a given knowledge slot (the app's own slot needs Vite's import.meta.env, which Node tests lack). */
export function rebuildChatBrainForTests(slot: KnowledgeSlot): Mind {
  shared = null;
  buildSharedBrain(slot);
  return shared as unknown as Mind;
}

/** What the orchestrator has seen in the real chat (null when it is not connected): the numbers that decide shadow -> on. */
export function getOrchestratorStatus(): OrchestratorStatus | null {
  getAxonBrain();
  return sharedOrchestrated ? sharedOrchestrated.orchestratorStatus() : null;
}

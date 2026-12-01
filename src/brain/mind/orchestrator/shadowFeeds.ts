/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Step 4 (Director D56, 2026-12-01): SHADOW FEEDS. For one turn it assembles the optional typed inputs of the CORTEX tap from the real pieces:
 * the real objective (directiveUnderstanding), the capability view (real sources, cortexS3RealSources), and look-ahead advice (foresight adapter).
 * The orchestrator calls it only when a feeds function was passed in its options; without one nothing changes. Any failure returns no feeds,
 * never a throw, and no feed can change a reply: the tap only records. Metadata is not security: the real permission check still runs at execution.
 */
import { buildDirectiveUnderstanding, toObjectiveRef } from '../understanding/directiveUnderstanding.ts';
import { buildCapabilityView, type CapabilityViewSources } from '../cortex/adapters/cortexS3CapabilityView.ts';
import { buildForesightAdvice } from '../cortex/adapters/cortexS8ForesightAdapter.ts';
import type { CortexTapInput } from './cortexTap.ts';

export interface ShadowFeedsContext { readonly turnId: string; readonly toolId: string; readonly missingText: boolean }
export type ShadowFeedValues = Partial<Pick<CortexTapInput, 'objective' | 'capabilityView' | 'foresight'>>;
export type ShadowFeeds = (context: ShadowFeedsContext) => ShadowFeedValues;

const DEFAULT_MAX_CANDIDATES = 8;

export function createShadowFeeds(sources: CapabilityViewSources, options: { readonly maxCandidates?: number } = {}): ShadowFeeds {
  return (context) => {
    try {
      const understood = buildDirectiveUnderstanding({ turnId: context.turnId, toolId: context.toolId, missingSlots: context.missingText ? ['text'] : [] });
      if (!understood.ok) return {};
      const objective = toObjectiveRef(understood.value);
      const clause = understood.value.clauses[0]!;
      const feeds: { objective: typeof objective; capabilityView?: NonNullable<CortexTapInput['capabilityView']>; foresight?: NonNullable<CortexTapInput['foresight']> } = { objective };
      const ids = [...new Set([...(context.toolId === '' ? [] : [context.toolId]), ...sources.schemas.map((schema) => schema.tool)])];
      const view = buildCapabilityView(sources, { turnId: context.turnId, clauseRef: clause.id, toolIds: ids, maxCandidates: options.maxCandidates ?? DEFAULT_MAX_CANDIDATES });
      if (view.candidates.length > 0) feeds.capabilityView = { candidates: view.candidates, permissions: view.permissions };
      const advice = buildForesightAdvice({ objectiveId: context.turnId, items: [{ id: clause.id, capabilityId: clause.toolId === '' ? 'tool' : clause.toolId, dependencies: [], reversibility: 'REVERSIBLE', state: 'NOT_STARTED' }] });
      if (advice.ok) feeds.foresight = advice.value;
      return feeds;
    } catch { return {}; }
  };
}

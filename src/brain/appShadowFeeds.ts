/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Director D57 (2026-12-01), APP-LEVEL COLLECTOR for the SHADOW feeds (continues D56's step 4).
 * It gathers, from the real registries, the facts the capability view needs (the same facts tests/liveAdmission.test.ts collects) and hands
 * them to createShadowFeeds. SHADOW ONLY: the feeds are recorded by the CORTEX tap, never used for a reply, and any trouble returns
 * "no facts" (the view then says UNKNOWN) or no feeds, never a throw. Metadata is not security: the real permission check still happens when a tool runs.
 * CHARTER (D321, S3 finish): unless the caller passes one, the stored Charter and its real integrity check are read per turn (appCharterFacts.ts);
 * with no stored Charter the default is used, with no browser storage the old stand-in (default, integrity true) is used.
 */
import { createShadowFeeds, type ShadowFeeds } from './mind/orchestrator/shadowFeeds';
import { buildRealCapabilitySources } from './mind/cortex/adapters/cortexS3RealSources';
import type { Charter } from '../mind/charter/charter';
import { readShadowCharter } from './appCharterFacts';
import type { AdmissionFacts } from '../tools/runners/liveAdmission';
import { LIVE_TASKS, LIVE_CHOICES } from '../tools/runners/liveSwitches';
import { findRunner } from '../tools/runners/runnerRegistry';
import { getSchema } from './mind/schema/actionSchemas';
import { LANE_GUARDS } from './mind/laneGuards';
import { getAxonEngine } from '../kernel/axonEngine';
import { listChatActions } from '../capabilities/index';

export interface AppFactsOptions {
  readonly charter?: Charter;
  readonly integrityOk?: boolean;
  readonly now?: () => string;
  readonly spentToday?: () => number;
}

const has = (table: object, id: string): boolean => Object.prototype.hasOwnProperty.call(table, id);

/** Facts about one tool from the live registries, or undefined when the registries cannot be read (the view then says UNKNOWN). */
export function collectAdmissionFacts(id: string): AdmissionFacts | undefined {
  try {
    const schema = getSchema(id);
    const task = has(LIVE_TASKS, id) ? LIVE_TASKS[id]! : null;
    const kernelIds = new Set(getAxonEngine().listActions().map((a) => a.id));
    const chat = new Map(listChatActions().map((x) => [x.action.id, x.action.status]));
    return {
      id,
      hasRunner: findRunner(id) !== null,
      hasSchema: schema !== null,
      hasTaskEntry: task !== null,
      kernelActionRegistered: task !== null && kernelIds.has(task.actionId),
      chatActionAvailable: chat.get('act.' + id) === 'available',
      hasLaneGuard: has(LANE_GUARDS, id),
      schemaHasChoiceSlot: schema !== null && schema.slots.some((s) => s.kind === 'choice'),
      hasLiveChoices: has(LIVE_CHOICES, id),
    };
  } catch { return undefined; }
}

/** The feeds function the orchestrator takes. Built per turn from the live registries; trouble gives no feeds. */
export function createAppShadowFeeds(options: AppFactsOptions = {}): ShadowFeeds {
  return (context) => {
    try {
      const stored = options.charter === undefined ? readShadowCharter() : null;
      const { sources } = buildRealCapabilitySources({
        charter: options.charter ?? stored!.charter,
        integrityOk: options.integrityOk ?? (stored === null ? true : stored.integrityOk),
        now: (options.now ?? (() => new Date().toISOString()))(),
        spentToday: (options.spentToday ?? (() => 0))(),
        admissionFactsOf: collectAdmissionFacts,
      });
      return createShadowFeeds(sources)(context);
    } catch { return {}; }
  };
}

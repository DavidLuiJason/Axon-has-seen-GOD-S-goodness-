/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * CORTEX S3 FINISH (Director D56, 2026-12-01): the REAL sources for the capability view (cortexS3CapabilityView.ts).
 * PURE and SHADOW: it only ANSWERS questions for the view. Nothing here runs a tool, and metadata is not security:
 * the real permission check still happens at execution time (Charter broker). Every outside fact is passed in as an argument.
 *   permissionOf  <- Charter broker decide() per effect of the tool's action schema; strictest wins (ALLOW < ASK < NEVER)
 *   admission     <- liveAdmission admissionProblems() on facts the caller collected (no facts = UNKNOWN)
 *   resourceOf    <- budgetView() outcome on a budget input the caller supplies (none or invalid = UNKNOWN)
 *   schemas       <- ACTION_SCHEMAS unless the caller passes others
 * A tool whose effects touch no Charter lane (it only shows a result) is ALLOW under code PURE_LOCAL; this equals what the tap already assumes.
 */
import { decide, type Request } from '../../../../mind/charter/broker.ts';
import type { Charter } from '../../../../mind/charter/charter.ts';
import { admissionProblems, type AdmissionFacts } from '../../../../tools/runners/liveAdmission.ts';
import { budgetView, type BudgetOutcome } from '../../../../budget/budgetView.ts';
import { ACTION_SCHEMAS } from '../../schema/actionSchemas.ts';
import type { ActionSchema, Effect } from '../../schema/schemaTypes.ts';
import type { CapabilityViewSources } from './cortexS3CapabilityView.ts';

export interface CharterTarget { readonly lane: string; readonly action: string }
type Permission = 'ALLOW' | 'ASK' | 'NEVER';

/** Which Charter action each schema effect is judged by. An owner decision: unlisted meaning stays here, in one table. */
export const EFFECT_CHARTER_TARGET: Readonly<Record<Effect, CharterTarget | null>> = Object.freeze({
  'shows-result': null,
  'reads-file': { lane: 'files', action: 'files.read' },
  'writes-file': { lane: 'files', action: 'files.write' },
  'stores-note': { lane: 'learning', action: 'learning.save' },
  'changes-setting': { lane: 'system', action: 'system.edit' },
  'uses-camera': { lane: 'media', action: 'media.create' },
  'uses-microphone': { lane: 'media', action: 'media.create' },
  'uses-network': { lane: 'web', action: 'web.fetch' },
  'sends': { lane: 'messages', action: 'messages.send' },
  'spends': { lane: 'money', action: 'money.pay' },
  'deletes': { lane: 'files', action: 'files.delete' },
});

export interface RealSourceFacts {
  readonly charter: Charter;
  /** True only when the Charter is signed and passed its integrity check. */
  readonly integrityOk: boolean;
  readonly now: string;
  readonly spentToday: number;
  readonly admissionFactsOf: (toolId: string) => AdmissionFacts | undefined;
  readonly budgetInputOf?: (toolId: string) => unknown;
  readonly deviceHas?: CapabilityViewSources['deviceHas'];
  readonly schemas?: readonly ActionSchema[];
}

export interface RealSourceExplanation {
  readonly permission: Permission;
  readonly charterRuleIds: readonly string[];
  readonly admissionProblems: readonly string[] | null;
  readonly resource: 'AVAILABLE' | 'CONSTRAINED' | 'BLOCKED' | 'UNKNOWN';
  readonly code: 'PURE_LOCAL' | 'CHARTER' | 'NO_SCHEMA' | 'CHARTER_UNREADABLE';
}

const RANK: Readonly<Record<Permission, number>> = Object.freeze({ ALLOW: 0, ASK: 1, NEVER: 2 });
const DECISION: Readonly<Record<string, Permission>> = Object.freeze({ allow: 'ALLOW', ask: 'ASK', deny: 'NEVER' });

export function buildRealCapabilitySources(facts: RealSourceFacts): { readonly sources: CapabilityViewSources; readonly explain: (toolId: string) => RealSourceExplanation } {
  const schemas = facts.schemas ?? ACTION_SCHEMAS;

  const targetsOf = (schema: ActionSchema): CharterTarget[] => {
    const seen = new Set<string>();
    const out: CharterTarget[] = [];
    for (const effect of schema.effects) {
      const target = EFFECT_CHARTER_TARGET[effect];
      if (target === null || target === undefined || seen.has(target.action)) continue;
      seen.add(target.action);
      out.push(target);
    }
    return out;
  };

  const permission = (toolId: string): { permission: Permission; ids: string[]; code: RealSourceExplanation['code'] } => {
    try {
      const schema = schemas.find((item) => item.tool === toolId);
      if (schema === undefined) return { permission: 'NEVER', ids: [], code: 'NO_SCHEMA' };
      const targets = targetsOf(schema);
      if (targets.length === 0) return { permission: 'ALLOW', ids: [], code: 'PURE_LOCAL' };
      let strictest: Permission = 'ALLOW';
      const ids: string[] = [];
      for (const target of targets) {
        const request: Request = { lane: target.lane, action: target.action, origin: 'axon' };
        const decision = decide(facts.charter, request, { now: facts.now, spentToday: facts.spentToday, integrity: { ok: facts.integrityOk } });
        const mapped: Permission = DECISION[decision.decision] ?? 'NEVER';
        ids.push(decision.ruleId);
        if (RANK[mapped] > RANK[strictest]) strictest = mapped;
      }
      return { permission: strictest, ids, code: 'CHARTER' };
    } catch {
      return { permission: 'NEVER', ids: [], code: 'CHARTER_UNREADABLE' };
    }
  };

  const admission = (toolId: string): 'LIVE' | 'NOT_LIVE' | 'UNKNOWN' => {
    try {
      const known = facts.admissionFactsOf(toolId);
      if (known === undefined || known === null) return 'UNKNOWN';
      const problems = admissionProblems(known);
      if (problems.length === 1 && problems[0] === 'bad-facts') return 'UNKNOWN';
      return problems.length === 0 ? 'LIVE' : 'NOT_LIVE';
    } catch {
      return 'UNKNOWN';
    }
  };

  const resource = (toolId: string): BudgetOutcome => {
    try {
      if (facts.budgetInputOf === undefined) return 'UNKNOWN';
      const input = facts.budgetInputOf(toolId);
      if (input === undefined) return 'UNKNOWN';
      const view = budgetView(input);
      return view.ok ? view.value.outcome : 'UNKNOWN';
    } catch {
      return 'UNKNOWN';
    }
  };

  const sources: CapabilityViewSources = {
    schemas,
    admission,
    permissionOf: (toolId) => permission(toolId).permission,
    resourceOf: resource,
    deviceHas: facts.deviceHas ?? (() => 'UNKNOWN'),
  };

  const explain = (toolId: string): RealSourceExplanation => {
    const p = permission(toolId);
    let problems: readonly string[] | null = null;
    try {
      const known = facts.admissionFactsOf(toolId);
      problems = known === undefined || known === null ? null : admissionProblems(known);
    } catch {
      problems = null;
    }
    return { permission: p.permission, charterRuleIds: p.ids, admissionProblems: problems, resource: resource(toolId), code: p.code };
  };

  return { sources, explain };
}

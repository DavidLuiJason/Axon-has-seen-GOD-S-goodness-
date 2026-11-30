/** A read-only catalogue over protocol implementations; it never executes a protocol. */
import {
  normalizeProtocolFacets,
  validateProtocolDefinition,
  type ProtocolDefinition,
  type ProtocolFacets,
  type ProtocolKind,
  type ProtocolOwnerSystem,
} from './protocolContract.ts';

export type ProtocolRegistryError = {
  readonly code: 'DUPLICATE_ID' | 'INVALID_DEFINITION';
  readonly id: string;
};
export interface ProtocolRegistryFilter {
  readonly kind?: ProtocolKind;
  readonly ownerSystem?: ProtocolOwnerSystem;
}
export interface ProtocolRegistry {
  readonly errors: readonly ProtocolRegistryError[];
  list(filter?: ProtocolRegistryFilter): readonly ProtocolDefinition[];
  get(id: string): ProtocolDefinition | null;
  facets(id: string): ProtocolFacets;
}

const sourceCortex = 'src/brain/mind/cortex/';
const sourceCouncil = 'src/brain/mind/judgment/council.ts';

function definition(
  id: string,
  name: string,
  kind: ProtocolDefinition['kind'],
  ownerSystem: ProtocolDefinition['ownerSystem'],
  sourceRef: string,
  sideEffects: ProtocolDefinition['sideEffects'] = 'NONE',
  needsPermission = false,
): ProtocolDefinition {
  return Object.freeze({
    id, name, version: 1, kind, ownerSystem, sourceRef, sideEffects, needsPermission, lifecycle: 'REGISTERED',
  });
}

/** Inventory grounded in the files present in AXON-CG1-MINI-BASE. */
export const EXISTING_PROTOCOLS: Readonly<Record<string, ProtocolDefinition>> = Object.freeze({
  cortexObjectiveFrame: definition('cortex.objectiveFrame', 'objectiveFrame', 'UNDERSTANDING', 'CORTEX', sourceCortex + 'objectiveFrame.ts'),
  cortexOptionGenerator: definition('cortex.optionGenerator', 'optionGenerator', 'JUDGMENT', 'CORTEX', sourceCortex + 'optionGenerator.ts'),
  cortexOptionEvaluator: definition('cortex.optionEvaluator', 'optionEvaluator', 'JUDGMENT', 'CORTEX', sourceCortex + 'optionEvaluator.ts'),
  cortexAskPolicy: definition('cortex.askPolicy', 'askPolicy', 'JUDGMENT', 'CORTEX', sourceCortex + 'askPolicy.ts'),
  cortexTaskGraph: definition('cortex.taskGraph', 'taskGraph', 'JUDGMENT', 'CORTEX', sourceCortex + 'taskGraph.ts'),
  cortexReconcile: definition('cortex.reconcile', 'reconcile', 'JUDGMENT', 'CORTEX', sourceCortex + 'reconcile.ts'),
  cortexVerifyRecover: definition('cortex.verifyRecover', 'verifyRecover', 'MONITORING', 'CORTEX', sourceCortex + 'verifyRecover.ts'),
  cortexKnowledgeNeed: definition('cortex.knowledgeNeed', 'knowledgeNeed', 'UNDERSTANDING', 'CORTEX', sourceCortex + 'knowledgeNeed.ts'),
  cortexMethods: definition('cortex.methods', 'methods', 'JUDGMENT', 'CORTEX', sourceCortex + 'methods.ts'),
  cortexRelationReasoner: definition('cortex.relationReasoner', 'relationReasoner', 'UNDERSTANDING', 'CORTEX', sourceCortex + 'relationReasoner.ts'),
  adapterKnowledge: definition('cortex.adapter.knowledge', 'cortexA1Knowledge', 'ACTION', 'CORTEX', sourceCortex + 'adapters/cortexA1Knowledge.ts', 'EXTERNAL', true),
  adapterMethodsRelations: definition('cortex.adapter.methodsRelations', 'cortexA2MethodsRelations', 'JUDGMENT', 'CORTEX', sourceCortex + 'adapters/cortexA2MethodsRelations.ts'),
  adapterCommitmentSignals: definition('cortex.adapter.commitmentSignals', 'cortexA3CommitmentSignals', 'UNDERSTANDING', 'CORTEX', sourceCortex + 'adapters/cortexA3CommitmentSignals.ts'),
  councilPurpose: definition('council.PURPOSE', 'councilPurpose', 'JUDGMENT', 'COUNCIL', sourceCouncil),
  councilMethod: definition('council.METHOD', 'councilMethod', 'JUDGMENT', 'COUNCIL', sourceCouncil),
  councilAdvocate: definition('council.ADVOCATE', 'councilAdvocate', 'JUDGMENT', 'COUNCIL', sourceCouncil),
  councilCritic: definition('council.CRITIC', 'councilCritic', 'JUDGMENT', 'COUNCIL', sourceCouncil),
  councilGaps: definition('council.GAPS', 'councilGaps', 'JUDGMENT', 'COUNCIL', sourceCouncil),
  councilOutsider: definition('council.OUTSIDER', 'councilOutsider', 'JUDGMENT', 'COUNCIL', sourceCouncil),
  councilTime: definition('council.TIME', 'councilTime', 'JUDGMENT', 'COUNCIL', sourceCouncil),
  councilFailure: definition('council.FAILURE', 'councilFailure', 'JUDGMENT', 'COUNCIL', sourceCouncil),
  councilOthers: definition('council.OTHERS', 'councilOthers', 'JUDGMENT', 'COUNCIL', sourceCouncil),
});

const compareId = (left: string, right: string): number => left < right ? -1 : left > right ? 1 : 0;

/** Builds a frozen, deterministic view. Duplicate ids keep the first definition and are reported. */
export function createProtocolRegistry(
  defs: readonly ProtocolDefinition[],
  facts: Readonly<Record<string, Partial<ProtocolFacets>>> = {},
): ProtocolRegistry {
  const byId = new Map<string, ProtocolDefinition>();
  const facetById = new Map<string, ProtocolFacets>();
  const errors: ProtocolRegistryError[] = [];
  try {
    for (const raw of defs) {
      const result = validateProtocolDefinition(raw);
      if (!result.ok) {
        const id = typeof raw === 'object' && raw !== null && typeof (raw as { id?: unknown }).id === 'string'
          ? (raw as { id: string }).id : '';
        errors.push(Object.freeze({ code: 'INVALID_DEFINITION', id }));
        continue;
      }
      if (byId.has(result.value.id)) {
        errors.push(Object.freeze({ code: 'DUPLICATE_ID', id: result.value.id }));
        continue;
      }
      byId.set(result.value.id, result.value);
      const fact = facts[result.value.id];
      const factRecord = typeof fact === 'object' && fact !== null && !Array.isArray(fact) ? fact : {};
      const registrationFact = Object.prototype.hasOwnProperty.call(factRecord, 'registered')
        ? factRecord : { ...factRecord, registered: 'YES' };
      facetById.set(result.value.id, normalizeProtocolFacets(registrationFact));
    }
  } catch {
    errors.push(Object.freeze({ code: 'INVALID_DEFINITION', id: '' }));
  }
  const frozenErrors = Object.freeze(errors.slice());
  const unknown = normalizeProtocolFacets(null);
  return Object.freeze({
    errors: frozenErrors,
    list(filter: ProtocolRegistryFilter = {}): readonly ProtocolDefinition[] {
      const values = Array.from(byId.values()).filter((item) =>
        (filter.kind === undefined || item.kind === filter.kind) &&
        (filter.ownerSystem === undefined || item.ownerSystem === filter.ownerSystem));
      values.sort((left, right) => compareId(left.id, right.id));
      return Object.freeze(values);
    },
    get(id: string): ProtocolDefinition | null {
      return byId.get(id) ?? null;
    },
    facets(id: string): ProtocolFacets {
      return facetById.get(id) ?? unknown;
    },
  });
}

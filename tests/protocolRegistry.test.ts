import { existsSync } from 'node:fs';
import {
  EXISTING_PROTOCOLS,
  createProtocolRegistry,
  type ProtocolDefinition,
  type ProtocolFacets,
} from '../src/brain/mind/protocol/protocolRegistry.ts';
import { validateProtocolDefinition } from '../src/brain/mind/protocol/protocolContract.ts';

let checks = 0;
function check(condition: unknown, label: string): asserts condition {
  checks += 1;
  if (!condition) throw new Error(`FAIL: ${label}`);
}

const base: ProtocolDefinition = {
  id: 'sample.one', name: 'sampleOne', version: 1, kind: 'UNDERSTANDING', ownerSystem: 'CORTEX',
  sourceRef: 'src/brain/mind/cortex/sample.ts', sideEffects: 'NONE', needsPermission: false, lifecycle: 'REGISTERED',
};

const valid = validateProtocolDefinition(base);
check(valid.ok && valid.value.id === 'sample.one', 'P01 valid protocol definition accepted');
check(!validateProtocolDefinition({ ...base, id: '' }).ok, 'P02 empty id rejected');
check(!validateProtocolDefinition({ ...base, kind: 'EXECUTE' }).ok, 'P03 wrong kind rejected');
check(!validateProtocolDefinition({ ...base, version: 1.5 }).ok, 'P04 non-integer version rejected');
check(!validateProtocolDefinition({ ...base, ownerSystem: 'BRAIN' }).ok, 'P05 wrong owner system rejected');
check(!validateProtocolDefinition({ ...base, sideEffects: 'MAGIC' }).ok, 'P06 wrong side-effect code rejected');
check(!validateProtocolDefinition({ ...base, lifecycle: 'ACTIVE' }).ok, 'P07 wrong lifecycle rejected');
check(!validateProtocolDefinition({ ...base, needsPermission: 'no' }).ok, 'P08 permission flag must be boolean');
check(!validateProtocolDefinition({ ...base, description: 'free text' }).ok, 'P09 free-text extension field rejected');
check(!validateProtocolDefinition({ ...base, sourceRef: 'not a repository path' }).ok, 'P10 sourceRef must be a repository path');
check(!validateProtocolDefinition(null).ok, 'P11 null input rejected without throwing');
const unreadable = Object.defineProperty({}, 'id', { get: () => { throw new Error('unreadable'); } });
check(!validateProtocolDefinition(unreadable).ok, 'P11b throwing getters are rejected without escaping');

const registry = createProtocolRegistry([
  { ...base, id: 'zeta' },
  { ...base, id: 'alpha' },
  { ...base, id: 'sample.one', name: 'firstDefinition' },
  { ...base, id: 'sample.one', name: 'secondDefinition' },
], {
  'sample.one': { exists: 'YES', operational: 'NO' },
});
const ordered = registry.list();
check(ordered.map((item) => item.id).join(',') === 'alpha,sample.one,zeta', 'P12 list order is deterministic by id');
check(registry.get('sample.one')?.name === 'firstDefinition', 'P13 duplicate id keeps the first definition');
check(registry.errors.length === 1 && registry.errors[0]?.code === 'DUPLICATE_ID', 'P14 duplicate id is reported');
check(registry.get('missing') === null, 'P15 missing id returns null');
check(registry.list({ kind: 'UNDERSTANDING' }).length === 3, 'P16 kind filter works');
check(registry.list({ ownerSystem: 'CORTEX' }).length === 3, 'P17 owner filter works');
const partial = registry.facets('sample.one');
check(partial.exists === 'YES' && partial.operational === 'NO', 'P18 supplied facet answers are preserved');
check(partial.registered === 'YES' && partial.healthy === 'UNKNOWN', 'P19 registry membership is YES while absent health facts remain UNKNOWN');
const unknown: ProtocolFacets = registry.facets('zeta');
check(Object.entries(unknown).every(([key, value]) => key === 'registered' ? value === 'YES' : value === 'UNKNOWN'), 'P20 membership is known but all other unspecified facets remain UNKNOWN');
check(registry.facets('absent').exists === 'UNKNOWN' && registry.facets('absent').registered === 'UNKNOWN', 'P21 unknown protocol facts are not guessed');
check(Object.isFrozen(ordered) && Object.isFrozen(ordered[0]), 'P22 list and definitions are frozen');
const explicitUnknown = createProtocolRegistry([{ ...base, id: 'unknown-registration' }], { 'unknown-registration': { registered: 'UNKNOWN' } });
check(explicitUnknown.facets('unknown-registration').registered === 'UNKNOWN', 'P22b explicit UNKNOWN registration fact is preserved');
check(Object.isFrozen(registry.get('sample.one')) && Object.isFrozen(partial), 'P23 get and facets are frozen');
check(registry.list()[0]?.id === registry.list()[0]?.id, 'P24 repeated list calls are deterministic');

const known = Object.values(EXISTING_PROTOCOLS);
check(known.length === 22, 'P25 inventory contains the ten visible CORTEX parts, three adapters, and nine Council seats');
const councilSeats = known.filter((item) => item.ownerSystem === 'COUNCIL');
check(councilSeats.length === 9, 'P26 Council inventory contains nine seats');
check(councilSeats.every((item) => item.kind === 'JUDGMENT' && item.sourceRef === 'src/brain/mind/judgment/council.ts'), 'P27 Council seats remain JUDGMENT owned by COUNCIL and point to council.ts');
check(new Set(councilSeats.map((item) => item.id)).size === 9, 'P28 Council seat ids are unique');
const cortexParts = known.filter((item) => item.ownerSystem === 'CORTEX' && item.id.startsWith('cortex.') && !item.id.startsWith('cortex.adapter.'));
check(cortexParts.length === 10, 'P29 visible CORTEX parts remain owned by CORTEX');
check(known.filter((item) => item.id.startsWith('cortex.adapter.')).length === 3, 'P30 all three real adapters are listed separately');
check(cortexParts.every((item) => item.sourceRef.startsWith('src/brain/mind/cortex/')), 'P31 CORTEX source paths point into the real CORTEX folder');
check(Object.isFrozen(EXISTING_PROTOCOLS) && known.every((item) => Object.isFrozen(item)), 'P32 existing protocol inventory and definitions are frozen');
check(known.every((item) => existsSync(item.sourceRef)), 'P33 every inventory sourceRef points to a file present in this repository');

console.log(`protocolRegistry: ${checks} checks; 0 failed`);

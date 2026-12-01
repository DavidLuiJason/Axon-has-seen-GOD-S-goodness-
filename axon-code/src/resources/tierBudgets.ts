// ACX-23: per-tier budgets (roadmap rule 8). Every number here is an ESTIMATE until a phone measures it;
// the weakest tier is the floor, and an unknown phone is treated as the weakest.
export type DeviceTier = 'weak' | 'mid' | 'strong';
export interface DeviceProfileInput { ramMb?: number; lowRamFlag?: boolean; cpuCores?: number; freeStorageMb?: number }
export interface TierBudget {
  tier: DeviceTier;
  reason: string;
  maxSourceBytes: number;
  outputCapBytes: number;
  timeoutMs: number;
  concurrentRuns: number;
  openEditors: number;
  pythonPack: 'off' | 'ask-first' | 'optional';
  typescriptInBrowser: boolean;
  measured: false;
  label: 'ESTIMATE';
}
const TABLE: Record<DeviceTier, Omit<TierBudget, 'tier' | 'reason'>> = {
  weak:   { maxSourceBytes: 256 * 1024,  outputCapBytes: 64 * 1024,  timeoutMs: 3000, concurrentRuns: 1, openEditors: 4,  pythonPack: 'off',       typescriptInBrowser: false, measured: false, label: 'ESTIMATE' },
  mid:    { maxSourceBytes: 1024 * 1024, outputCapBytes: 256 * 1024, timeoutMs: 5000, concurrentRuns: 1, openEditors: 8,  pythonPack: 'ask-first', typescriptInBrowser: false, measured: false, label: 'ESTIMATE' },
  strong: { maxSourceBytes: 1024 * 1024, outputCapBytes: 256 * 1024, timeoutMs: 8000, concurrentRuns: 2, openEditors: 16, pythonPack: 'optional',  typescriptInBrowser: true,  measured: false, label: 'ESTIMATE' }
};
export function classifyTier(profile: DeviceProfileInput | null | undefined): { tier: DeviceTier; reason: string } {
  if (!profile || !Number.isFinite(profile.ramMb) || (profile.ramMb as number) <= 0) return { tier: 'weak', reason: 'The phone did not report its memory, so the weakest tier is used.' };
  const ram = profile.ramMb as number;
  if (profile.lowRamFlag === true || ram < 3000) return { tier: 'weak', reason: `Memory is ${Math.round(ram)} MB or the phone is flagged low-memory.` };
  if (Number.isFinite(profile.freeStorageMb) && (profile.freeStorageMb as number) < 500) return { tier: 'weak', reason: 'Free storage is under 500 MB.' };
  if (ram < 6500) return { tier: 'mid', reason: `Memory is ${Math.round(ram)} MB.` };
  return { tier: 'strong', reason: `Memory is ${Math.round(ram)} MB.` };
}
export function budgetFor(profile: DeviceProfileInput | null | undefined): TierBudget {
  const { tier, reason } = classifyTier(profile);
  return Object.freeze({ tier, reason, ...TABLE[tier] });
}
/** Under memory pressure a budget only ever goes DOWN one tier, never up. */
export function stepDown(budget: TierBudget): TierBudget {
  const order: DeviceTier[] = ['weak', 'mid', 'strong'];
  const lower = order[Math.max(0, order.indexOf(budget.tier) - 1)] as DeviceTier;
  return Object.freeze({ tier: lower, reason: `Stepped down from ${budget.tier} because of memory pressure.`, ...TABLE[lower] });
}
export function describeBudget(b: TierBudget): string {
  const python = b.pythonPack === 'off' ? 'Python is off on this phone' : b.pythonPack === 'ask-first' ? 'Python needs a download and I will ask before getting it' : 'Python is available as an optional download';
  return `This phone is treated as ${b.tier} (${b.reason}) Runs stop after ${b.timeoutMs / 1000} s, keep ${Math.round(b.outputCapBytes / 1024)} KiB of output, and ${b.concurrentRuns} run(s) go at once. ${python}. These limits are estimates until measured on the phone.`;
}

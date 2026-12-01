// ACX-34: the CODER slot. A coder PROPOSES; AXON patches a COPY, runs the tests, reads the failures, asks again,
// and stops at the step budget. AXON says "works" only when tests ran and none failed. The original is never changed.
export interface CoderRequest { goal: string; files: Readonly<Record<string, string>>; tests: Readonly<Record<string, string>>; failures: string[]; step: number; template?: { id: string; params: Record<string, unknown> } }
export interface CoderProposal { files: Record<string, string>; note: string }
export interface Coder { id: string; kind: 'template' | 'outside-model' | 'on-device'; needsPermission: boolean; propose(request: CoderRequest): Promise<CoderProposal | null> }
export interface TestResult { ran: number; passed: number; failed: number; output: string }
export interface TestRunner { run(files: Readonly<Record<string, string>>): Promise<TestResult> }
export type LoopStatus = 'NO_CODER' | 'PERMISSION_DENIED' | 'RUN_NOT_APPROVED' | 'CODER_DECLINED' | 'UNSAFE_PROPOSAL' | 'NO_TESTS' | 'TESTS_PASSED' | 'TESTS_FAILED';
export interface LoopStep { step: number; note: string; ran: number; passed: number; failed: number; output: string }
export interface LoopResult { status: LoopStatus; works: boolean; message: string; steps: LoopStep[]; workingCopy: Record<string, string>; changedPaths: string[] }
export interface LoopOptions { goal: string; files: Record<string, string>; tests?: Record<string, string>; template?: CoderRequest['template']; stepBudget?: number; userApprovedRun: boolean; coder: Coder | null; runner: TestRunner; permit?: (coder: Coder) => boolean | Promise<boolean> }

const MAX_FILES = 50; const MAX_FILE_BYTES = 256 * 1024;
export const NO_CODER_MESSAGE = 'No coder is connected, so I cannot write new code. To connect one: pick a proven template, or allow an outside model (I will ask your permission first). I can still read, check, format, search, compare and run your code.';

function unsafePath(path: string): boolean {
  return typeof path !== 'string' || !path || path.startsWith('/') || path.includes('\\') || path.split('/').some((p) => p === '..' || p === '' || p === '.') || path.length > 200;
}
export function validateProposal(files: Record<string, string>): string | null {
  const keys = Object.keys(files);
  if (!keys.length) return 'The coder returned no files.';
  if (keys.length > MAX_FILES) return `The coder returned more than ${MAX_FILES} files.`;
  for (const key of keys) {
    if (unsafePath(key)) return `The coder used an unsafe file path: ${JSON.stringify(key).slice(0, 80)}.`;
    if (typeof files[key] !== 'string' || (files[key] as string).length > MAX_FILE_BYTES) return `The file ${key} is not text or is larger than 256 KiB.`;
  }
  return null;
}

export async function runCoderLoop(options: LoopOptions): Promise<LoopResult> {
  const original = { ...options.files };
  const workingCopy: Record<string, string> = { ...original };
  const tests = { ...(options.tests ?? {}) };
  const steps: LoopStep[] = [];
  const done = (status: LoopStatus, message: string, works = false): LoopResult => ({ status, works, message, steps, workingCopy, changedPaths: Object.keys(workingCopy).filter((k) => workingCopy[k] !== original[k]).sort() });
  if (!options.coder) return done('NO_CODER', NO_CODER_MESSAGE);
  if (options.userApprovedRun !== true) return done('RUN_NOT_APPROVED', 'Nothing was run. Code is only run after you press Run yourself.');
  if (options.coder.needsPermission) {
    const allowed = options.permit ? await options.permit(options.coder) : false;
    if (allowed !== true) return done('PERMISSION_DENIED', `The coder "${options.coder.id}" needs your permission and did not get it, so I did not contact it.`);
  }
  const budget = Math.min(8, Math.max(1, Math.trunc(options.stepBudget ?? 4)));
  let failures: string[] = [];
  for (let step = 1; step <= budget; step += 1) {
    const proposal = await options.coder.propose({ goal: options.goal, files: Object.freeze({ ...workingCopy }), tests: Object.freeze({ ...tests }), failures: [...failures], step, ...(options.template ? { template: options.template } : {}) });
    if (!proposal) return done('CODER_DECLINED', `The coder "${options.coder.id}" did not propose anything for this request.`);
    const problem = validateProposal(proposal.files);
    if (problem) return done('UNSAFE_PROPOSAL', `${problem} Nothing was applied.`);
    Object.assign(workingCopy, proposal.files);
    const result = await options.runner.run({ ...workingCopy, ...tests });
    steps.push({ step, note: proposal.note.slice(0, 300), ran: result.ran, passed: result.passed, failed: result.failed, output: result.output.slice(0, 4000) });
    if (result.ran === 0) return done('NO_TESTS', 'No tests ran, so I cannot say this works. Give me a test, or ask me to write one and show it to you.');
    if (result.failed === 0 && result.passed === result.ran) return done('TESTS_PASSED', `It works as far as these ${result.ran} test(s) go: all passed. The tests are shown with the result; they are not proof beyond what they check.`, true);
    failures = [result.output.slice(0, 2000)];
  }
  return done('TESTS_FAILED', `After ${budget} attempt(s) the tests still fail, so I am not claiming this works. The last failure is in the step list.`);
}
export const noTests: TestRunner = { async run() { return { ran: 0, passed: 0, failed: 0, output: '' }; } };

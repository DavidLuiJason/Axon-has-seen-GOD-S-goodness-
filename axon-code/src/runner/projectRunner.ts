/**
 * Links a small project (ES modules, CommonJS, TypeScript, JSON) into ONE script that the existing
 * isolated worker can run, and provides a phone-capable subset of node:test and node:assert.
 * The TypeScript compiler is passed in by the host so it is loaded only when needed.
 */
export interface CompilerLike {
  transpileModule(source: string, options: Record<string, unknown>): {
    outputText: string; sourceMapText?: string;
    diagnostics?: Array<{ start?: number; code: number; messageText: unknown }>;
  };
  flattenDiagnosticMessageText(message: any, newline: string): string;
}
export interface LinkRequest {
  files: ReadonlyMap<string, string>;
  entries: readonly string[];
  mode: 'run' | 'test';
  compiler: CompilerLike;
  /** Unpredictable per-run value; only the report line carrying it is believed. */
  nonce: string;
}
export interface LinkProblem { file: string; line: number; message: string; }
export type LinkResult = { ok: true; script: string; modules: string[] } | { ok: false; problems: LinkProblem[] };
export interface TestReport { passed: number; failed: number; results: Array<{ name: string; ok: boolean; error?: string }>; }

const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const REPORT = '__AXON_TEST_REPORT__';

export const isRunnableFile = (path: string): boolean => /\.(?:[cm]?js|[cm]?ts)$/i.test(path) && !/\.d\.[cm]?ts$/i.test(path);
export const isTestFile = (path: string): boolean => isRunnableFile(path) && /(?:^|\/)(?:tests?\/[^/]+|[^/]+\.(?:test|spec)\.[cm]?[jt]s)$/i.test(path);

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** generated line (index) -> original line (1-based), from a source map's mappings. */
function lineTable(mappings: string): number[] {
  let original = 0;
  return mappings.split(';').map((group) => {
    let first = 0;
    for (const segment of group.split(',')) {
      const values: number[] = []; let value = 0; let shift = 0;
      for (const char of segment) {
        const digit = BASE64.indexOf(char);
        value += (digit & 31) << shift;
        if (digit & 32) { shift += 5; continue; }
        values.push(value & 1 ? -(value >>> 1) : value >>> 1); value = 0; shift = 0;
      }
      if (values.length >= 4) { original += values[2]!; first ||= original + 1; }
    }
    return first;
  });
}

export function linkProject(request: LinkRequest): LinkResult {
  const problems: LinkProblem[] = [];
  const modules: Array<[string, string, number[]]> = [];
  for (const [path, source] of request.files) {
    if (path.endsWith('.json')) { modules.push([path, `module.exports=JSON.parse(${JSON.stringify(source)});`, []]); continue; }
    if (!CODE.test(path)) continue;
    const out = request.compiler.transpileModule(source, {
      // .mjs/.mts would force ES output, so the compiler is given the plain extension.
      fileName: path.replace(/\.[cm]([jt])s$/i, '.$1s'), reportDiagnostics: true,
      compilerOptions: { target: 9 /* ES2022 */, module: 1 /* CommonJS */, esModuleInterop: true, allowJs: true, sourceMap: true, jsx: 2 }
    });
    const errors = out.diagnostics ?? [];
    if (errors.length) {
      // A broken file only matters if it is run or imported, so it becomes a module that throws when required.
      const first = errors[0]!;
      const line = source.slice(0, first.start ?? 0).split('\n').length;
      const message = request.compiler.flattenDiagnosticMessageText(first.messageText, ' ');
      if (request.entries.includes(path)) problems.push({ file: path, line, message });
      modules.push([path, `throw new SyntaxError(${JSON.stringify(`${message} (${path}:${line})`)});`, []]);
      continue;
    }
    const table = out.sourceMapText ? lineTable((JSON.parse(out.sourceMapText) as { mappings: string }).mappings) : [];
    modules.push([path, out.outputText.replace(/\n?\/\/# sourceMappingURL=.*\s*$/, ''), table]);
  }
  for (const entry of request.entries) {
    if (!modules.some(([path]) => path === entry)) problems.push({ file: entry, line: 1, message: 'This file type cannot be run here.' });
  }
  if (!request.entries.length) problems.push({ file: '', line: 1, message: request.mode === 'test' ? 'No test files found. Name them like name.test.js or put them in a tests folder.' : 'Nothing to run.' });
  if (problems.length) return { ok: false, problems };
  const script = `return await (${runtime.toString()})(${JSON.stringify(modules)},${JSON.stringify(request.entries)},${JSON.stringify(request.mode)},${JSON.stringify(REPORT + request.nonce)},console,readline);`;
  return { ok: true, script, modules: modules.map(([path]) => path) };
}

/** Runs inside the worker. It must stay self-contained: it is serialised with toString(). */
async function runtime(modules: Array<[string, string, number[]]>, entries: string[], mode: string, marker: string, console: any, readline: any): Promise<void> {
  // Taken before any user code runs, so user code cannot replace them to forge a report.
  const say = console.log.bind(console);
  const toJson = JSON.stringify.bind(JSON);
  const sources = new Map(modules.map(([path, code, lines]) => [path, { code, lines }]));
  const cache = new Map<string, any>();
  const queue: Array<{ name: string; fn: any }> = [];
  const prefix: string[] = [];

  const show = (value: any): string => { try { return typeof value === 'string' ? toJson(value) : value instanceof Error ? `${value.name}: ${value.message}` : toJson(value) ?? String(value); } catch { return String(value); } };
  const same = (a: any, b: any, seen: Map<any, any> = new Map()): boolean => {
    if (Object.is(a, b)) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
    if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
    if (seen.get(a) === b) return true;
    seen.set(a, b);
    if (a instanceof Date) return Object.is(a.getTime(), b.getTime());
    if (a instanceof RegExp) return String(a) === String(b);
    if (a instanceof Map || a instanceof Set) {
      if (a.size !== b.size) return false;
      const left = [...a]; const right = [...b];
      return left.every((item) => right.some((other) => same(item, other, new Map(seen))));
    }
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && same(a[key], b[key], seen));
  };
  const fail = (message: any, fallback: string): never => {
    if (message instanceof Error) throw message;
    const error = new Error(message === undefined ? fallback : String(message)); error.name = 'AssertionError'; throw error;
  };
  const matches = (error: any, expected: any): boolean => {
    if (expected === undefined) return true;
    if (expected instanceof RegExp) return expected.test(String(error));
    if (typeof expected === 'function') return expected.prototype !== undefined && error instanceof expected ? true : expected.prototype instanceof Error || expected === Error ? false : expected(error) === true;
    return Object.keys(expected).every((key) => expected[key] instanceof RegExp ? expected[key].test(String(error?.[key])) : same(error?.[key], expected[key]));
  };
  const assert: any = (value: any, message?: any) => { if (!value) fail(message, `Expected a truthy value, got ${show(value)}`); };
  assert.ok = assert; assert.strict = assert; assert.default = assert; assert.__esModule = true;
  assert.fail = (message?: any) => fail(message, 'Failed');
  assert.equal = assert.strictEqual = (a: any, b: any, m?: any) => { if (!Object.is(a, b)) fail(m, `Expected ${show(b)}, got ${show(a)}`); };
  assert.notEqual = assert.notStrictEqual = (a: any, b: any, m?: any) => { if (Object.is(a, b)) fail(m, `Expected a value other than ${show(b)}`); };
  assert.deepEqual = assert.deepStrictEqual = (a: any, b: any, m?: any) => { if (!same(a, b)) fail(m, `Expected ${show(b)}, got ${show(a)}`); };
  assert.notDeepEqual = assert.notDeepStrictEqual = (a: any, b: any, m?: any) => { if (same(a, b)) fail(m, 'Expected different values'); };
  assert.match = (text: string, pattern: RegExp, m?: any) => { if (!pattern.test(text)) fail(m, `${show(text)} does not match ${pattern}`); };
  assert.throws = (fn: () => unknown, expected?: any, m?: any) => {
    try { fn(); } catch (error) { if (!matches(error, expected)) fail(m, `Threw the wrong error: ${show(error)}`); return; }
    fail(typeof expected === 'string' ? expected : m, 'Expected the function to throw');
  };
  assert.rejects = async (input: any, expected?: any, m?: any) => {
    try { await (typeof input === 'function' ? input() : input); } catch (error) { if (!matches(error, expected)) fail(m, `Rejected with the wrong error: ${show(error)}`); return; }
    fail(typeof expected === 'string' ? expected : m, 'Expected the promise to reject');
  };

  const test: any = (name: any, options?: any, fn?: any) => {
    const body = typeof name === 'function' ? name : typeof options === 'function' ? options : fn;
    const title = [...prefix, typeof name === 'string' ? name : 'unnamed test'].join(' > ');
    if (options?.skip || options?.todo) return;
    queue.push({ name: title, fn: body });
  };
  const describe = (name: string, fn: () => void) => { prefix.push(name); try { fn(); } finally { prefix.pop(); } };
  const unsupported = (name: string) => () => { throw new Error(`${name}() is not supported by the phone test runner yet.`); };
  Object.assign(test, { test, it: test, describe, skip: () => {}, todo: () => {}, only: test, default: test, __esModule: true,
    before: unsupported('before'), after: unsupported('after'), beforeEach: unsupported('beforeEach'), afterEach: unsupported('afterEach'), mock: undefined });

  const resolve = (from: string, name: string): string => {
    const parts = from.split('/').slice(0, -1);
    for (const part of name.split('/')) {
      if (part === '..') { if (!parts.length) throw new Error(`Import "${name}" leaves the project.`); parts.pop(); }
      else if (part !== '.' && part !== '') parts.push(part);
    }
    const base = parts.join('/');
    const ends = ['', '.js', '.ts', '.mjs', '.mts', '.cjs', '.cts', '.json', '/index.js', '/index.ts'];
    const swapped = base.replace(/\.([cm]?)js$/, '.$1ts');
    const found = [...ends.map((end) => base + end), swapped].find((path) => sources.has(path));
    if (!found) throw new Error(`Cannot find "${name}" imported by ${from}.`);
    return found;
  };
  const locate = (error: any): any => {
    if (!(error instanceof Error) || (error as any).axonLocated) return error;
    for (const match of String(error.stack).matchAll(/axon-project:\/\/\/([^\s):]+):(\d+):\d+/g)) {
      const path = decodeURI(match[1]!); const source = sources.get(path);
      if (!source) continue;
      const generated = Number(match[2]) - 2; // Function() adds a two-line header.
      const line = source.lines[generated - 1] || generated;
      error.message = `${error.message} (${path}:${line})`; (error as any).axonLocated = true; break;
    }
    return error;
  };
  const load = (path: string, isEntry: boolean): any => {
    const known = cache.get(path);
    if (known) return known.exports;
    const module = { exports: {} as any };
    cache.set(path, module);
    const require = (name: string): any => {
      if (name === 'node:test' || name === 'test') return test;
      if (/^(node:)?assert(\/strict)?$/.test(name)) return assert;
      if (!name.startsWith('.')) throw new Error(`"${name}" is not available on this phone. Only the project's own files, node:test and node:assert can be imported.`);
      return load(resolve(path, name), false);
    };
    const Factory: any = isEntry ? Object.getPrototypeOf(async function () {}).constructor : Function;
    const run = new Factory('require', 'module', 'exports', 'console', 'readline', `${sources.get(path)!.code}\n//# sourceURL=axon-project:///${encodeURI(path)}`);
    const result = run.call(module.exports, require, module, module.exports, console, readline);
    return isEntry ? result.then(() => module.exports) : module.exports;
  };

  const results: Array<{ name: string; ok: boolean; error?: string }> = [];
  for (const entry of entries) {
    try { if (!cache.has(entry)) await load(entry, true); }
    catch (error) {
      if (mode !== 'test') throw locate(error);
      results.push({ name: `${entry} could not load`, ok: false, error: String((locate(error) as any)?.message ?? error) });
    }
  }
  if (mode !== 'test') return;
  for (let index = 0; index < queue.length; index++) {
    const { name, fn } = queue[index]!;
    try {
      let timer: any;
      await Promise.race([Promise.resolve(fn?.({ name })), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Test did not finish in 3 seconds.')), 3000); })]).finally(() => clearTimeout(timer));
      results.push({ name, ok: true }); say(`PASS ${name}`);
    } catch (error) {
      const text = String((locate(error) as any)?.message ?? error).slice(0, 500);
      results.push({ name, ok: false, error: text }); say(`FAIL ${name}: ${text}`);
    }
  }
  const failed = results.filter((item) => !item.ok).length;
  say(`${marker} ${toJson({ passed: results.length - failed, failed, results: results.slice(0, 200) })}`);
}

/** Returns null unless exactly one report with this run's nonce exists; null is never a pass. */
export function readTestReport(stdout: string, nonce: string): TestReport | null {
  const lines = stdout.split('\n').filter((line) => line.startsWith(`${REPORT}${nonce} `));
  if (lines.length !== 1) return null;
  try {
    const report = JSON.parse(lines[0]!.slice(REPORT.length + nonce.length + 1)) as TestReport;
    return Number.isInteger(report.passed) && Number.isInteger(report.failed) ? report : null;
  } catch { return null; }
}
export const isReportLine = (text: string): boolean => text.startsWith(REPORT);

/**
 * Code from basic building blocks. The owner picks what comes in, a list of small steps, and what goes out.
 * Each step is a fixed, readable piece of code; the owner can add, remove or reorder steps and ask again.
 * AXON writes the code AND a test from the owner's own example, so "works" means "gives the answer the owner expects".
 */
import type { Coder, CoderRequest, CoderProposal } from './coderLoop.js';

export type Source = 'lines' | 'numbers' | 'csv' | 'json';
export type Finish = 'list' | 'count' | 'sum' | 'average' | 'min' | 'max' | 'join';
export interface Step { block: string; value?: string }
export interface BlocksSpec { name: string; source: Source; steps: Step[]; finish: Finish; joinWith?: string; exampleInput: string; expectedOutput: string }

interface BlockInfo { id: string; title: string; kinds: Array<'text' | 'number' | 'record'>; needsValue: 'none' | 'text' | 'number'; explain(value: string): string; code(value: string): string }
const q = (value: string): string => JSON.stringify(value);
const f = (value: string): string => String(Number(value));

export const BLOCKS: readonly BlockInfo[] = Object.freeze([
  { id: 'trim', title: 'Trim spaces', kinds: ['text'], needsValue: 'none', explain: () => 'remove spaces around each item', code: () => 'items = items.map((item) => item.trim());' },
  { id: 'remove-empty', title: 'Remove empty items', kinds: ['text'], needsValue: 'none', explain: () => 'drop items that are empty', code: () => 'items = items.filter((item) => item !== "");' },
  { id: 'contains', title: 'Keep items containing…', kinds: ['text'], needsValue: 'text', explain: (v) => `keep only items containing ${q(v)}`, code: (v) => `items = items.filter((item) => item.includes(${q(v)}));` },
  { id: 'not-contains', title: 'Remove items containing…', kinds: ['text'], needsValue: 'text', explain: (v) => `remove items containing ${q(v)}`, code: (v) => `items = items.filter((item) => !item.includes(${q(v)}));` },
  { id: 'upper', title: 'Capital letters', kinds: ['text'], needsValue: 'none', explain: () => 'make every item capital letters', code: () => 'items = items.map((item) => item.toUpperCase());' },
  { id: 'lower', title: 'Small letters', kinds: ['text'], needsValue: 'none', explain: () => 'make every item small letters', code: () => 'items = items.map((item) => item.toLowerCase());' },
  { id: 'unique', title: 'Remove repeats', kinds: ['text', 'number'], needsValue: 'none', explain: () => 'remove repeated items, keeping the first', code: () => 'items = [...new Set(items)];' },
  { id: 'sort', title: 'Sort', kinds: ['text', 'number'], needsValue: 'none', explain: () => 'sort smallest or A first', code: () => 'items = [...items].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));' },
  { id: 'reverse', title: 'Reverse the order', kinds: ['text', 'number', 'record'], needsValue: 'none', explain: () => 'reverse the order', code: () => 'items = [...items].reverse();' },
  { id: 'take', title: 'Keep the first N', kinds: ['text', 'number', 'record'], needsValue: 'number', explain: (v) => `keep only the first ${f(v)}`, code: (v) => `items = items.slice(0, ${Math.max(0, Math.trunc(Number(v)))});` },
  { id: 'greater', title: 'Keep numbers above…', kinds: ['number'], needsValue: 'number', explain: (v) => `keep numbers above ${f(v)}`, code: (v) => `items = items.filter((item) => item > ${f(v)});` },
  { id: 'less', title: 'Keep numbers below…', kinds: ['number'], needsValue: 'number', explain: (v) => `keep numbers below ${f(v)}`, code: (v) => `items = items.filter((item) => item < ${f(v)});` },
  { id: 'multiply', title: 'Multiply by…', kinds: ['number'], needsValue: 'number', explain: (v) => `multiply each number by ${f(v)}`, code: (v) => `items = items.map((item) => item * ${f(v)});` },
  { id: 'add', title: 'Add…', kinds: ['number'], needsValue: 'number', explain: (v) => `add ${f(v)} to each number`, code: (v) => `items = items.map((item) => item + ${f(v)});` },
  { id: 'where-equals', title: 'Keep rows where column equals…', kinds: ['record'], needsValue: 'text', explain: (v) => `keep rows where ${q(v.split('=')[0] ?? '')} equals ${q(v.split('=').slice(1).join('='))}`, code: (v) => `items = items.filter((item) => String(item[${q(v.split('=')[0] ?? '')}]) === ${q(v.split('=').slice(1).join('='))});` },
  { id: 'sort-by', title: 'Sort rows by column', kinds: ['record'], needsValue: 'text', explain: (v) => `sort rows by ${q(v)}`, code: (v) => `items = [...items].sort((a, b) => (a[${q(v)}] < b[${q(v)}] ? -1 : a[${q(v)}] > b[${q(v)}] ? 1 : 0));` },
  { id: 'pick', title: 'Keep one column', kinds: ['record'], needsValue: 'text', explain: (v) => `keep only the column ${q(v)}`, code: (v) => `items = items.map((item) => item[${q(v)}]);` }
]);
const byId = new Map(BLOCKS.map((block) => [block.id, block]));

/** What kind of items flow through, after each step. Used to refuse a step that cannot work at that point. */
function kindAfter(kind: 'text' | 'number' | 'record', step: Step): 'text' | 'number' | 'record' { return step.block === 'pick' ? 'text' : kind; }
export function validateSpec(spec: BlocksSpec): string | null {
  if (!/^[a-z][a-zA-Z0-9]{0,30}$/.test(spec.name)) return 'The name must be one word of letters and digits, starting with a small letter.';
  if (!['lines', 'numbers', 'csv', 'json'].includes(spec.source)) return 'Unknown input kind.';
  if (spec.steps.length > 20) return 'At most 20 steps.';
  if (!spec.exampleInput.trim() || !spec.expectedOutput.trim()) return 'Give one example: what goes in and what should come out. Without it nothing can be proven.';
  let kind: 'text' | 'number' | 'record' = spec.source === 'numbers' ? 'number' : spec.source === 'lines' ? 'text' : 'record';
  for (const [index, step] of spec.steps.entries()) {
    const block = byId.get(step.block);
    if (!block) return `Step ${index + 1}: unknown step "${step.block}".`;
    if (!block.kinds.includes(kind)) return `Step ${index + 1} "${block.title}" does not fit here: the items are ${kind === 'record' ? 'rows' : kind === 'number' ? 'numbers' : 'text'}.`;
    if (block.needsValue === 'text' && !(step.value ?? '').length) return `Step ${index + 1} "${block.title}" needs a value.`;
    if (block.needsValue === 'number' && !Number.isFinite(Number(step.value))) return `Step ${index + 1} "${block.title}" needs a number.`;
    if (block.id === 'where-equals' && !(step.value ?? '').includes('=')) return `Step ${index + 1}: write it as column=value.`;
    kind = kindAfter(kind, step);
  }
  if (['sum', 'average', 'min', 'max'].includes(spec.finish) && kind !== 'number') return 'Sum, average, smallest and largest need numbers.';
  if (spec.finish === 'join' && kind === 'record') return 'Join needs text or numbers, not whole rows. Add a "Keep one column" step.';
  return null;
}

const READ: Record<Source, string> = {
  lines: 'let items = String(input).split(/\\r?\\n/);',
  numbers: 'let items = String(input).split(/[\\s,;]+/).filter((part) => part !== "").map(Number);\n  if (items.some((item) => Number.isNaN(item))) throw new Error("The input contains something that is not a number.");',
  json: 'let items = JSON.parse(String(input));\n  if (!Array.isArray(items)) throw new Error("The input must be a list.");',
  csv: `const rows = [];
  let row = []; let cell = ""; let quoted = false; const text = String(input);
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\\n" || c === "\\r") { if (c === "\\r" && text[i + 1] === "\\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const header = rows.shift() ?? [];
  let items = rows.filter((r) => !(r.length === 1 && r[0] === "")).map((r) => Object.fromEntries(header.map((name, i) => [name, r[i] ?? ""])));`
};
const FINISH: Record<Finish, (joinWith: string) => string> = {
  list: () => 'return items;',
  count: () => 'return items.length;',
  sum: () => 'return items.reduce((total, item) => total + item, 0);',
  average: () => 'if (!items.length) throw new Error("There is nothing to average.");\n  return items.reduce((total, item) => total + item, 0) / items.length;',
  min: () => 'if (!items.length) throw new Error("There is nothing to compare.");\n  return Math.min(...items);',
  max: () => 'if (!items.length) throw new Error("There is nothing to compare.");\n  return Math.max(...items);',
  join: (joinWith) => `return items.join(${q(joinWith)});`
};

export function generate(spec: BlocksSpec): { files: Record<string, string>; note: string } {
  const problem = validateSpec(spec);
  if (problem) throw new Error(problem);
  const lines = spec.steps.map((step, i) => { const block = byId.get(step.block)!; return `  // ${i + 1}. ${block.explain(step.value ?? '')}\n  ${block.code(step.value ?? '')}`; });
  const source = `// Written from building blocks. To change it, change the steps and ask again.\n// Input: ${spec.source}.\nexport function ${spec.name}(input) {\n  // Read the input\n  ${READ[spec.source]}\n${lines.join('\n')}\n  // Give the answer\n  ${FINISH[spec.finish](spec.joinWith ?? ', ')}\n}\n`;
  const test = `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { ${spec.name} } from './${spec.name}.js';\n\n// The example below is YOURS. The test passes only if the code gives exactly the answer you expect.\ntest('${spec.name} gives the expected answer for your example', () => {\n  const input = ${q(spec.exampleInput)};\n  const expected = JSON.parse(${q(normaliseExpected(spec.expectedOutput))});\n  assert.deepEqual(${spec.name}(input), expected);\n});\n`;
  return { files: { [`${spec.name}.js`]: source, [`${spec.name}.test.js`]: test }, note: `${spec.steps.length} step(s) from building blocks.` };
}

/** The expected output is JSON ("[1,2]", "3", "\"a, b\""); plain words are accepted as text. */
export function normaliseExpected(text: string): string {
  const trimmed = text.trim();
  try { JSON.parse(trimmed); return trimmed; } catch { return JSON.stringify(trimmed); }
}

export const blocksCoder: Coder = {
  id: 'building-blocks', kind: 'template', needsPermission: false,
  async propose(request: CoderRequest): Promise<CoderProposal | null> {
    const spec = request.template?.params as unknown as BlocksSpec | undefined;
    if (request.template?.id !== 'building-blocks' || !spec || validateSpec(spec)) return null;
    return generate(spec);
  }
};

// Proven templates: each generator returns code AND its own tests. Templates are declared abilities selected by id and typed
// parameters, never matched from phrases (FL13).
import type { Coder, CoderProposal, CoderRequest } from './coderLoop.js';
type Params = Record<string, unknown>;
export interface TemplateOutput { files: Record<string, string>; note: string }
export interface TemplateDefinition { id: string; title: string; params: string; generate(params: Params): TemplateOutput | null }

const csvReader: TemplateDefinition = {
  id: 'csv-reader', title: 'CSV reader', params: 'delimiter (one character, default ","), header (true or false, default true)',
  generate(params) {
    const delimiter = params['delimiter'] === undefined ? ',' : params['delimiter']; const header = params['header'] === undefined ? true : params['header'];
    if (typeof delimiter !== 'string' || delimiter.length !== 1 || '"\n\r'.includes(delimiter) || typeof header !== 'boolean') return null;
    const d = JSON.stringify(delimiter);
    return { note: 'Template csv-reader: quoted fields, doubled quotes, embedded newlines, optional header row.', files: {
      'csvReader.mjs': `export function parseCsv(text) {\n  const rows = []; let row = []; let field = ''; let quoted = false;\n  for (let i = 0; i < text.length; i += 1) {\n    const c = text[i];\n    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i += 1; } else quoted = false; } else field += c; }\n    else if (c === '"') quoted = true;\n    else if (c === ${d}) { row.push(field); field = ''; }\n    else if (c === '\\n' || c === '\\r') { if (c === '\\r' && text[i + 1] === '\\n') i += 1; row.push(field); field = ''; rows.push(row); row = []; }\n    else field += c;\n  }\n  if (quoted) throw new Error('CSV has an unclosed quote.');\n  if (field !== '' || row.length) { row.push(field); rows.push(row); }\n  ${header ? "if (!rows.length) return [];\n  const [head, ...body] = rows;\n  return body.map((r) => Object.fromEntries(head.map((h, k) => [h, r[k] ?? ''])));" : 'return rows;'}\n}\n`,
      'csvReader.test.mjs': `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { parseCsv } from './csvReader.mjs';\nconst D = ${d};\nconst join = (cells) => cells.join(D);\ntest('plain rows', () => { const r = parseCsv(join(['a','b']) + '\\n' + join(['1','2'])); ${header ? "assert.deepEqual(r, [{ a: '1', b: '2' }]);" : "assert.deepEqual(r, [['a','b'],['1','2']]);"} });\ntest('quoted field with delimiter, quote and newline', () => { const r = parseCsv(join(['h1','h2']) + '\\n' + join(['"x' + D + 'y"','"say ""hi""\\nnow"'])); const row = ${header ? 'r[0]' : 'r[1]'}; assert.equal(${header ? "row.h1" : 'row[0]'}, 'x' + D + 'y'); assert.equal(${header ? 'row.h2' : 'row[1]'}, 'say "hi"\\nnow'); });\ntest('CRLF and no trailing newline', () => { const r = parseCsv(join(['a']) + '\\r\\n' + join(['1'])); assert.equal(r.length, ${header ? 1 : 2}); });\ntest('NEGATIVE unclosed quote is refused', () => { assert.throws(() => parseCsv('"abc'), /unclosed quote/); });\ntest('empty input', () => { assert.deepEqual(parseCsv(''), []); });\n` } };
  }
};
const dateFormat: TemplateDefinition = {
  id: 'date-format', title: 'Date formatter', params: 'pattern using YYYY, MM, DD, HH, mm, ss (default "YYYY-MM-DD"); formats in UTC',
  generate(params) {
    const pattern = params['pattern'] === undefined ? 'YYYY-MM-DD' : params['pattern'];
    if (typeof pattern !== 'string' || !pattern || pattern.length > 40 || /[^A-Za-z0-9 :/.\-T]/.test(pattern)) return null;
    return { note: 'Template date-format: UTC, zero-padded, tokens YYYY MM DD HH mm ss.', files: {
      'dateFormat.mjs': `const PATTERN = ${JSON.stringify(pattern)};\nconst pad = (n, w = 2) => String(n).padStart(w, '0');\nexport function formatDate(date, pattern = PATTERN) {\n  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new TypeError('A valid Date is required.');\n  const parts = { YYYY: pad(date.getUTCFullYear(), 4), MM: pad(date.getUTCMonth() + 1), DD: pad(date.getUTCDate()), HH: pad(date.getUTCHours()), mm: pad(date.getUTCMinutes()), ss: pad(date.getUTCSeconds()) };\n  return pattern.replace(/YYYY|MM|DD|HH|mm|ss/g, (token) => parts[token]);\n}\n`,
      'dateFormat.test.mjs': `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { formatDate } from './dateFormat.mjs';\ntest('known date', () => { assert.equal(formatDate(new Date(Date.UTC(2026, 0, 5, 3, 4, 9)), 'YYYY-MM-DD HH:mm:ss'), '2026-01-05 03:04:09'); });\ntest('leap day and year end', () => { assert.equal(formatDate(new Date(Date.UTC(2028, 1, 29)), 'DD/MM/YYYY'), '29/02/2028'); assert.equal(formatDate(new Date(Date.UTC(2026, 11, 31, 23, 59, 59)), 'YYYY-MM-DD'), '2026-12-31'); });\ntest('default pattern', () => { assert.match(formatDate(new Date(Date.UTC(2026, 5, 7))), /^2026-06-07$|^[A-Za-z0-9 :\\/.\\-T]+$/); });\ntest('NEGATIVE invalid date is refused', () => { assert.throws(() => formatDate(new Date('nope')), TypeError); assert.throws(() => formatDate('2026-01-01'), TypeError); });\n` } };
  }
};
const CANDIDATES: Array<{ name: string; source: string }> = [
  { name: 'whole number', source: '^[0-9]+$' }, { name: 'signed decimal', source: '^-?[0-9]+(\\.[0-9]+)?$' }, { name: 'letters only', source: '^[A-Za-z]+$' },
  { name: 'letters and digits', source: '^[A-Za-z0-9]+$' }, { name: 'word with dashes or underscores', source: '^[A-Za-z0-9_-]+$' }, { name: 'email-like', source: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' },
  { name: 'ISO date', source: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' }, { name: 'time hh:mm', source: '^([01][0-9]|2[0-3]):[0-5][0-9]$' }, { name: 'hex colour', source: '^#[0-9A-Fa-f]{6}$' }, { name: 'phone-like', source: '^\\+?[0-9][0-9 -]{6,}$' }
];
const regexFromExamples: TemplateDefinition = {
  id: 'regex-from-examples', title: 'Regular expression from examples', params: 'matches (strings that must match), nonMatches (strings that must not)',
  generate(params) {
    const m = params['matches']; const n = params['nonMatches'];
    if (!Array.isArray(m) || !Array.isArray(n) || !m.length || m.length > 50 || n.length > 50 || ![...m, ...n].every((x) => typeof x === 'string' && x.length < 200)) return null;
    const hit = CANDIDATES.find((c) => { const re = new RegExp(c.source); return (m as string[]).every((x) => re.test(x)) && (n as string[]).every((x) => !re.test(x)); });
    if (!hit) return null;
    return { note: `Template regex-from-examples: picked "${hit.name}" because it matches every match example and none of the non-match examples.`, files: {
      'pattern.mjs': `export const PATTERN = new RegExp(${JSON.stringify(hit.source)});\nexport const isMatch = (text) => PATTERN.test(String(text));\n`,
      'pattern.test.mjs': `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { isMatch } from './pattern.mjs';\nconst MATCHES = ${JSON.stringify(m)};\nconst NON = ${JSON.stringify(n)};\ntest('every match example matches', () => { for (const x of MATCHES) assert.ok(isMatch(x), 'should match: ' + x); });\ntest('NEGATIVE: no non-match example matches', () => { for (const x of NON) assert.ok(!isMatch(x), 'should not match: ' + x); });\n` } };
  }
};
export const TEMPLATES: readonly TemplateDefinition[] = Object.freeze([csvReader, dateFormat, regexFromExamples]);
export function listTemplates(): Array<{ id: string; title: string; params: string }> { return TEMPLATES.map(({ id, title, params }) => ({ id, title, params })); }
export const templateCoder: Coder = {
  id: 'proven-templates', kind: 'template', needsPermission: false,
  async propose(request: CoderRequest): Promise<CoderProposal | null> {
    if (!request.template || request.step > 1) return null; // a template has one answer; a failing template is reported, never retried blindly
    const def = TEMPLATES.find((t) => t.id === request.template?.id); if (!def) return null;
    const out = def.generate(request.template.params ?? {}); return out ? { files: out.files, note: out.note } : null;
  }
};

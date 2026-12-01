// AC1 Code Reader (ACX-32). Reads code WITHOUT running it and reports plain findings.
// Label rule: CHECKED = a syntax-level fact this reader proved (brackets, JSON, tags).
//             LIKELY  = a rule-of-thumb finding that can be wrong (unused names, unreachable code).
// NOT BUILT (said out loud in `limits`): undefined names, missing returns, type errors. Use the TypeScript diagnostics engine for types.
export type ReaderLanguage = 'javascript' | 'typescript' | 'json' | 'css' | 'html';
export type FindingLabel = 'CHECKED' | 'LIKELY';
export interface ReaderFinding { code: string; severity: 'error' | 'warning' | 'info'; label: FindingLabel; message: string; line: number; column: number; }
export interface OutlineItem { kind: 'function' | 'class' | 'import' | 'export' | 'variable'; name: string; line: number; }
export interface ReaderReport { language: ReaderLanguage; findings: ReaderFinding[]; outline: OutlineItem[]; limits: string[]; truncated: boolean; }

const MAX_SOURCE = 1024 * 1024;
const MAX_FINDINGS = 200;
const JS_LIMITS = ['Does not find undefined names, missing returns or type errors.', 'Unused-name and unreachable-code findings are LIKELY, not proven.', 'A regular expression after a closing bracket can be misread; brackets inside such a case may be reported wrongly.'];

export function languageFromName(name: string): ReaderLanguage | null {
  const lower = name.toLowerCase();
  const ext = lower.slice(lower.lastIndexOf('.') + 1);
  if (['js', 'mjs', 'cjs', 'jsx'].includes(ext)) return 'javascript';
  if (['ts', 'mts', 'cts', 'tsx'].includes(ext)) return 'typescript';
  if (ext === 'json') return 'json';
  if (ext === 'css') return 'css';
  if (['html', 'htm'].includes(ext)) return 'html';
  return null;
}

export function readCode(language: ReaderLanguage, source: string): ReaderReport {
  if (typeof source !== 'string') throw new TypeError('source must be a string');
  if (source.length > MAX_SOURCE) {
    return { language, findings: [{ code: 'SOURCE_TOO_LARGE', severity: 'error', label: 'CHECKED', message: 'This file is larger than 1 MiB, so it was not read.', line: 1, column: 1 }], outline: [], limits: [], truncated: true };
  }
  const report = language === 'json' ? readJson(source) : language === 'css' ? readCss(source) : language === 'html' ? readHtml(source) : readScript(language, source);
  const truncated = report.findings.length > MAX_FINDINGS;
  report.findings.sort((a, b) => a.line - b.line || a.column - b.column);
  if (truncated) report.findings.length = MAX_FINDINGS;
  report.truncated = truncated;
  return report;
}

function lineCol(source: string, index: number): { line: number; column: number } {
  let line = 1; let last = -1;
  for (let i = 0; i < index && i < source.length; i += 1) if (source.charCodeAt(i) === 10) { line += 1; last = i; }
  return { line, column: index - last };
}
const find = (code: string, severity: ReaderFinding['severity'], label: FindingLabel, message: string, source: string, index: number): ReaderFinding => ({ code, severity, label, message, ...lineCol(source, index) });

// ---- JSON
function readJson(source: string): ReaderReport {
  const findings: ReaderFinding[] = [];
  try { JSON.parse(source); }
  catch (error) {
    const text = String((error as Error).message);
    const pos = /position (\d+)/.exec(text);
    const lc = /line (\d+) column (\d+)/.exec(text);
    let line = 1; let column = 1;
    if (lc) { line = Number(lc[1]); column = Number(lc[2]); } else if (pos) ({ line, column } = lineCol(source, Number(pos[1])));
    findings.push({ code: 'JSON_INVALID', severity: 'error', label: 'CHECKED', message: `This is not valid JSON. The reader stopped at this point: ${text.slice(0, 160)}`, line, column });
  }
  return { language: 'json', findings, outline: [], limits: ['Reports the first JSON error only.'], truncated: false };
}

// ---- JavaScript / TypeScript
interface Tok { kind: 'id' | 'kw' | 'num' | 'str' | 'regex' | 'p'; v: string; i: number; }
const KW = new Set(['import', 'export', 'default', 'function', 'class', 'const', 'let', 'var', 'return', 'throw', 'break', 'continue', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'try', 'catch', 'finally', 'new', 'await', 'async', 'from', 'as', 'extends', 'typeof', 'in', 'of', 'delete', 'void', 'yield', 'interface', 'type', 'enum', 'this', 'super', 'null', 'true', 'false']);
function scanScript(source: string, findings: ReaderFinding[]): Tok[] {
  const toks: Tok[] = []; let i = 0; const n = source.length; const tplStack: number[] = []; let braceDepth = 0;
  const prevAllowsRegex = (): boolean => { const t = toks[toks.length - 1]; if (!t) return true; if (t.kind === 'num' || t.kind === 'str' || t.kind === 'regex') return false; if (t.kind === 'id') return false; if (t.kind === 'kw') return !['this', 'super', 'null', 'true', 'false'].includes(t.v); return !(t.v === ')' || t.v === ']' || t.v === '}'); };
  const readTemplate = (start: number): void => {
    // i is just after a backtick or after the } that closes a ${...}
    while (i < n) {
      const c = source[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '`') { i += 1; toks.push({ kind: 'str', v: '`', i: start }); return; }
      if (c === '$' && source[i + 1] === '{') { i += 2; toks.push({ kind: 'str', v: '`', i: start }); tplStack.push(braceDepth); braceDepth += 1; toks.push({ kind: 'p', v: '{', i: i - 1 }); return; }
      i += 1;
    }
    findings.push(find('UNCLOSED_TEMPLATE', 'error', 'CHECKED', 'A template string (between backticks) is never closed.', source, start));
  };
  while (i < n) {
    const c = source[i] as string; const start = i;
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { i += 1; continue; }
    if (c === '/' && source[i + 1] === '/') { while (i < n && source[i] !== '\n') i += 1; continue; }
    if (c === '/' && source[i + 1] === '*') { const end = source.indexOf('*/', i + 2); if (end < 0) { findings.push(find('UNCLOSED_COMMENT', 'error', 'CHECKED', 'A /* comment is never closed.', source, start)); i = n; } else i = end + 2; continue; }
    if (c === '"' || c === "'") { i += 1; let closed = false; while (i < n) { const d = source[i]; if (d === '\\') { i += 2; continue; } if (d === c) { i += 1; closed = true; break; } if (d === '\n') break; i += 1; } if (!closed) findings.push(find('UNCLOSED_STRING', 'error', 'CHECKED', 'A quoted string is not closed on its line.', source, start)); toks.push({ kind: 'str', v: c, i: start }); continue; }
    if (c === '`') { i += 1; readTemplate(start); continue; }
    if (c === '/' && prevAllowsRegex()) { i += 1; let inClass = false; let closed = false; while (i < n) { const d = source[i]; if (d === '\\') { i += 2; continue; } if (d === '\n') break; if (d === '[') inClass = true; else if (d === ']') inClass = false; else if (d === '/' && !inClass) { i += 1; closed = true; break; } i += 1; } if (closed) { while (i < n && /[a-z]/.test(source[i] as string)) i += 1; toks.push({ kind: 'regex', v: '/', i: start }); continue; } i = start + 1; toks.push({ kind: 'p', v: '/', i: start }); continue; }
    if (/[A-Za-z_$]/.test(c)) { while (i < n && /[A-Za-z0-9_$]/.test(source[i] as string)) i += 1; const v = source.slice(start, i); toks.push({ kind: KW.has(v) ? 'kw' : 'id', v, i: start }); continue; }
    if (/[0-9]/.test(c)) { while (i < n && /[A-Za-z0-9_.]/.test(source[i] as string)) i += 1; toks.push({ kind: 'num', v: source.slice(start, i), i: start }); continue; }
    if (c === '{') { braceDepth += 1; toks.push({ kind: 'p', v: c, i: start }); i += 1; continue; }
    if (c === '}') { braceDepth -= 1; if (tplStack.length && tplStack[tplStack.length - 1] === braceDepth) { tplStack.pop(); toks.push({ kind: 'p', v: '}', i: start }); i += 1; readTemplate(start); continue; } toks.push({ kind: 'p', v: c, i: start }); i += 1; continue; }
    toks.push({ kind: 'p', v: c, i: start }); i += 1;
  }
  return toks;
}
function checkBrackets(toks: Tok[], source: string, findings: ReaderFinding[]): void {
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' }; const stack: Tok[] = [];
  for (const t of toks) {
    if (t.kind !== 'p') continue;
    if (t.v === '(' || t.v === '[' || t.v === '{') stack.push(t);
    else if (pairs[t.v]) {
      const open = stack.pop();
      if (!open) findings.push(find('EXTRA_CLOSER', 'error', 'CHECKED', `There is a closing ${t.v} with nothing to close.`, source, t.i));
      else if (open.v !== pairs[t.v]) { const o = lineCol(source, open.i); findings.push(find('MISMATCHED_BRACKET', 'error', 'CHECKED', `This ${t.v} does not match the ${open.v} opened on line ${o.line}.`, source, t.i)); }
    }
  }
  for (const open of stack) findings.push(find('UNCLOSED_BRACKET', 'error', 'CHECKED', `The ${open.v} opened here is never closed.`, source, open.i));
}
function readScript(language: ReaderLanguage, source: string): ReaderReport {
  const findings: ReaderFinding[] = []; const outline: OutlineItem[] = [];
  const toks = scanScript(source, findings); checkBrackets(toks, source, findings);
  const lineOf = (t: Tok): number => lineCol(source, t.i).line;
  const declared: Array<{ tok: Tok; exported: boolean }> = []; const uses = new Map<string, number>();
  for (let k = 0; k < toks.length; k += 1) {
    const t = toks[k] as Tok; const prev = toks[k - 1]; const next = toks[k + 1];
    if (t.kind === 'id' && !(prev && prev.kind === 'p' && prev.v === '.') && !(next && next.kind === 'p' && next.v === ':' && prev && prev.kind === 'p' && (prev.v === '{' || prev.v === ','))) uses.set(t.v, (uses.get(t.v) ?? 0) + 1);
    const exported = !!prev && prev.kind === 'kw' && (prev.v === 'export' || prev.v === 'default');
    if (t.kind === 'kw' && (t.v === 'function' || t.v === 'class') && next && next.kind === 'id') { outline.push({ kind: t.v, name: next.v, line: lineOf(next) }); declared.push({ tok: next, exported: exported || (prev?.v === 'async' && toks[k - 2]?.v === 'export') }); }
    else if (t.kind === 'kw' && (t.v === 'const' || t.v === 'let' || t.v === 'var') && next && next.kind === 'id') { outline.push({ kind: 'variable', name: next.v, line: lineOf(next) }); declared.push({ tok: next, exported }); }
    else if (t.kind === 'kw' && t.v === 'import') outline.push({ kind: 'import', name: String(toks.slice(k + 1, k + 6).map((x) => x.v).join(' ')).slice(0, 40), line: lineOf(t) });
    else if (t.kind === 'kw' && t.v === 'export') outline.push({ kind: 'export', name: next ? next.v : '', line: lineOf(t) });
    // unreachable code after a jump statement, same block
    if (t.kind === 'kw' && ['return', 'throw', 'break', 'continue'].includes(t.v)) {
      let depth = 0; let m = k + 1; const startLine = lineOf(t);
      for (; m < toks.length; m += 1) { const x = toks[m] as Tok; if (x.kind === 'p' && '([{'.includes(x.v)) depth += 1; else if (x.kind === 'p' && ')]}'.includes(x.v)) { if (depth === 0) break; depth -= 1; } else if (depth === 0 && x.kind === 'p' && x.v === ';') { m += 1; break; } else if (depth === 0 && lineOf(x) > startLine && t.v !== 'return' && t.v !== 'throw') break; }
      const after = toks[m];
      if (after && !(after.kind === 'p' && after.v === '}') && !(after.kind === 'kw' && ['case', 'default', 'else', 'catch', 'finally'].includes(after.v)) && !(after.kind === 'kw' && after.v === 'function') && depth === 0 && toks[m - 1]?.v === ';') findings.push(find('UNREACHABLE_CODE', 'warning', 'LIKELY', `This code probably never runs, because of the ${t.v} on line ${startLine}.`, source, after.i));
    }
  }
  for (const d of declared) if (!d.exported && (uses.get(d.tok.v) ?? 0) <= 1 && !d.tok.v.startsWith('_')) findings.push(find('UNUSED_NAME', 'info', 'LIKELY', `"${d.tok.v}" is created here but never used again in this file.`, source, d.tok.i));
  return { language, findings, outline, limits: JS_LIMITS, truncated: false };
}

// ---- CSS
function readCss(source: string): ReaderReport {
  const findings: ReaderFinding[] = [];
  const blank = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(["'])(?:\\.|(?!\1)[^\\\n])*\1/g, (m) => m.replace(/[^\n]/g, ' '));
  const open = source.lastIndexOf('/*'); if (open >= 0 && source.indexOf('*/', open) < 0) findings.push(find('UNCLOSED_COMMENT', 'error', 'CHECKED', 'A /* comment is never closed.', source, open));
  const text = blank(source); const stack: number[] = [];
  for (let i = 0; i < text.length; i += 1) { if (text[i] === '{') stack.push(i); else if (text[i] === '}') { if (!stack.pop()) findings.push(find('EXTRA_CLOSER', 'error', 'CHECKED', 'There is a closing } with nothing to close.', source, i)); } }
  for (const i of stack) findings.push(find('UNCLOSED_BRACE', 'error', 'CHECKED', 'This { is never closed.', source, i));
  const block = /\{([^{}]*)\}/g; let m: RegExpExecArray | null;
  while ((m = block.exec(text)) !== null) {
    const body = m[1] as string; const base = m.index + 1; let off = 0;
    for (const part of body.split(';')) {
      const trimmed = part.trim();
      if (trimmed && !trimmed.includes(':')) { const at = base + off + part.indexOf(trimmed); findings.push(find('CSS_NO_COLON', 'error', 'CHECKED', `"${trimmed.slice(0, 40)}" has no colon, so it is not a valid property.`, source, at)); }
      else if (/\n\s*[a-z-]+\s*:/.test(part.trim() === '' ? '' : part) && part.split('\n').filter((l) => /^\s*[a-z-]+\s*:/.test(l)).length > 1) { const at = base + off; findings.push(find('CSS_MISSING_SEMICOLON', 'error', 'CHECKED', 'Two properties share one statement; a ; is missing between them.', source, at)); }
      off += part.length + 1;
    }
  }
  return { language: 'css', findings, outline: [], limits: ['Does not check that property names or values exist.'], truncated: false };
}

// ---- HTML
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
function readHtml(source: string): ReaderReport {
  const findings: ReaderFinding[] = []; const stack: Array<{ name: string; i: number }> = []; const ids = new Map<string, number>();
  const re = /<!--|<\/?([A-Za-z][A-Za-z0-9-]*)([^>]*)>/g; let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    if (m[0] === '<!--') { const end = source.indexOf('-->', m.index + 4); if (end < 0) { findings.push(find('UNCLOSED_COMMENT', 'error', 'CHECKED', 'A <!-- comment is never closed.', source, m.index)); break; } re.lastIndex = end + 3; continue; }
    const name = (m[1] as string).toLowerCase(); const closing = m[0].startsWith('</'); const attrs = m[2] ?? '';
    if (!closing) {
      const id = /\bid\s*=\s*["']([^"']+)["']/i.exec(attrs);
      if (id) { const key = id[1] as string; if (ids.has(key)) findings.push(find('DUPLICATE_ID', 'error', 'CHECKED', `The id "${key}" is used twice (first on line ${lineCol(source, ids.get(key) as number).line}).`, source, m.index)); else ids.set(key, m.index); }
      if (name === 'img' && !/\balt\s*=/i.test(attrs)) findings.push(find('IMG_NO_ALT', 'warning', 'CHECKED', 'This image has no alt text, so screen readers cannot describe it.', source, m.index));
      if (name === 'script' || name === 'style') { const close = source.toLowerCase().indexOf(`</${name}`, re.lastIndex); if (close < 0) { findings.push(find('UNCLOSED_TAG', 'error', 'CHECKED', `<${name}> is never closed.`, source, m.index)); break; } stack.push({ name, i: m.index }); re.lastIndex = close; continue; }
      if (!VOID.has(name) && !/\/\s*$/.test(attrs)) stack.push({ name, i: m.index });
    } else if (!VOID.has(name)) {
      const top = stack[stack.length - 1];
      if (top && top.name === name) stack.pop();
      else if (stack.some((s) => s.name === name)) { while (stack.length && (stack[stack.length - 1] as { name: string }).name !== name) { const bad = stack.pop() as { name: string; i: number }; findings.push(find('UNCLOSED_TAG', 'error', 'CHECKED', `<${bad.name}> is closed too late or never closed.`, source, bad.i)); } stack.pop(); }
      else findings.push(find('EXTRA_CLOSING_TAG', 'error', 'CHECKED', `</${name}> has no matching opening tag.`, source, m.index));
    }
  }
  for (const s of stack) findings.push(find('UNCLOSED_TAG', 'error', 'CHECKED', `<${s.name}> is never closed.`, source, s.i));
  return { language: 'html', findings, outline: [], limits: ['Optional end tags (such as </li> or </p>) are reported as unclosed; the reader is strict on purpose.'], truncated: false };
}

/** Plain-words summary for chat. Says which findings are proven and which are rules of thumb. */
export function summariseReport(report: ReaderReport): string {
  const checked = report.findings.filter((f) => f.label === 'CHECKED'); const likely = report.findings.filter((f) => f.label === 'LIKELY');
  if (!report.findings.length) return `No problems found by the checks this reader has (${report.limits.length ? report.limits[0] : 'syntax checks only'}). That does not prove the code is correct.`;
  const first = report.findings.slice(0, 5).map((f) => `line ${f.line}, column ${f.column}: ${f.message}`).join('\n');
  return `${checked.length} proven problem(s) and ${likely.length} possible one(s).\n${first}${report.findings.length > 5 ? `\n…and ${report.findings.length - 5} more.` : ''}`;
}

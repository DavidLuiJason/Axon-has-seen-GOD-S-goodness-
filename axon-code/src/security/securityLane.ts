// ACX-35 / AC5 security lane (X19). Static review of files the owner DECLARED in a scope file. It reads only declared paths,
// reports evidence with a line number and a suggested fix, and never prints a secret. It builds no attack tools and is not a proof of safety.
import { redactSensitiveText } from './secretRedactor.js';
export interface ScopeFile { name: string; allowPaths: string[]; denyPaths?: string[] }
export interface SecurityFinding { id: string; severity: 'high' | 'medium' | 'low' | 'info'; category: string; file: string; line: number; evidence: string; advice: string }
export interface SecurityReport { scopeName: string; scopeProblems: string[]; findings: SecurityFinding[]; skipped: Array<{ path: string; reason: string }>; filesRead: number; limits: string[] }
const LIMITS = ['Static reading of the declared files only; nothing was run or attacked.', 'No findings does not mean safe: it means these checks found nothing.', 'Heuristic findings can be wrong; each shows its evidence so you can judge.'];

export function validateScope(scope: ScopeFile): string[] {
  const problems: string[] = [];
  if (!scope || typeof scope.name !== 'string' || !scope.name.trim()) problems.push('The scope needs a name.');
  if (!scope || !Array.isArray(scope.allowPaths) || !scope.allowPaths.length) problems.push('The scope lists no allowed paths, so nothing may be read.');
  for (const p of [...(scope?.allowPaths ?? []), ...(scope?.denyPaths ?? [])]) {
    if (typeof p !== 'string' || !p || p.startsWith('/') || p.includes('\\') || p.split('/').includes('..') || p === '.' || p === '*' || p === '**') problems.push(`Scope path ${JSON.stringify(p).slice(0, 60)} is not allowed (use a relative folder or file, no "..", no "*" alone).`);
  }
  return problems;
}
const within = (path: string, prefix: string): boolean => path === prefix || path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`);
const clip = (text: string): string => redactSensitiveText(text.trim().slice(0, 120), 'diagnostics');

interface Rule { id: string; severity: SecurityFinding['severity']; category: string; test: RegExp; files: RegExp; advice: string; skipIf?: RegExp }
const RULES: Rule[] = [
  { id: 'SEC-SECRET-PRIVATE-KEY', severity: 'high', category: 'secret', test: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/, files: /./, advice: 'Remove the key from the project, rotate it, and load it from secure storage.' },
  { id: 'SEC-SECRET-TOKEN', severity: 'high', category: 'secret', test: /\b(?:AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|sk-[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/, files: /./, advice: 'Treat this token as leaked: revoke it, create a new one, keep it out of source files.' },
  { id: 'SEC-SECRET-ASSIGNMENT', severity: 'medium', category: 'secret', test: /\b(?:api[_-]?key|secret|token|password|passwd)\b["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i, files: /\.(?:js|mjs|cjs|ts|tsx|jsx|json|py|kt|java|xml|ya?ml|env|properties)$/i, advice: 'Move this value out of the source file into secure storage or an ignored environment file.', skipIf: /process\.env|getenv|example|placeholder|changeme|your[_-]/i },
  { id: 'SEC-EVAL', severity: 'high', category: 'code-injection', test: /(?<![A-Za-z0-9_$.])eval\s*\(/, files: /\.(?:js|mjs|cjs|ts|tsx|jsx|html?)$/i, advice: 'Avoid eval; parse data with JSON.parse or call a known function instead.' },
  { id: 'SEC-NEW-FUNCTION', severity: 'medium', category: 'code-injection', test: /\bnew\s+Function\s*\(/, files: /\.(?:js|mjs|cjs|ts|tsx|jsx|html?)$/i, advice: 'Building functions from strings runs text as code; keep this only inside a sandbox and never with outside text.' },
  { id: 'SEC-INNERHTML', severity: 'medium', category: 'script-injection', test: /\.(?:innerHTML|outerHTML)\s*(?:\+)?=(?!=)|document\.write\s*\(/, files: /\.(?:js|mjs|cjs|ts|tsx|jsx|html?)$/i, advice: 'Use textContent or build elements; never put outside text into HTML.' },
  { id: 'SEC-POSTMESSAGE-STAR', severity: 'medium', category: 'messaging', test: /postMessage\s*\([^)]*,\s*["']\*["']\s*\)/, files: /\.(?:js|mjs|cjs|ts|tsx|jsx|html?)$/i, advice: 'Name the exact target origin instead of "*". (A message sent from an opaque-origin sandbox frame may need "*"; check each case.)' },
  { id: 'SEC-ANDROID-DEBUGGABLE', severity: 'high', category: 'android', test: /android:debuggable\s*=\s*["']true["']/, files: /AndroidManifest\.xml$/, advice: 'Release builds must not be debuggable.' },
  { id: 'SEC-ANDROID-CLEARTEXT', severity: 'medium', category: 'android', test: /android:usesCleartextTraffic\s*=\s*["']true["']/, files: /AndroidManifest\.xml$/, advice: 'Turn cleartext traffic off unless a declared local test needs it.' },
  { id: 'SEC-ANDROID-BACKUP', severity: 'low', category: 'android', test: /android:allowBackup\s*=\s*["']true["']/, files: /AndroidManifest\.xml$/, advice: 'Backups can copy app data off the phone; set false or define backup rules.' }
];

function lineOf(text: string, index: number): number { let n = 1; for (let i = 0; i < index; i += 1) if (text.charCodeAt(i) === 10) n += 1; return n; }

function manifestFindings(file: string, text: string, out: SecurityFinding[]): void {
  const re = /<(activity|service|receiver|provider)\b([^>]*)>/g; let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const after = text.slice(m.index + m[0].length); const stop = after.search(/<\/(?:activity|service|receiver|provider)>|<(?:activity|service|receiver|provider)\b/);
    const body = (m[2] as string).trimEnd().endsWith('/') ? '' : (stop < 0 ? after : after.slice(0, stop));
    const attrs = m[2] as string; const exported = /android:exported\s*=\s*["']true["']/.test(attrs); const hasFilter = /<intent-filter/.test(body); const missing = !/android:exported\s*=/.test(attrs);
    const permission = /android:permission\s*=/.test(attrs); const launcher = /android\.intent\.category\.LAUNCHER/.test(body);
    if (exported && !permission && !launcher) out.push({ id: 'SEC-ANDROID-EXPORTED', severity: 'high', category: 'android', file, line: lineOf(text, m.index), evidence: clip(`<${m[1]} ${attrs}`), advice: 'An exported component with no permission can be started by any app. Set exported false or require a permission.' });
    else if (missing && hasFilter) out.push({ id: 'SEC-ANDROID-EXPORTED-IMPLICIT', severity: 'medium', category: 'android', file, line: lineOf(text, m.index), evidence: clip(`<${m[1]} ${attrs}`), advice: 'A component with an intent filter must say android:exported explicitly (required on Android 12 and later).' });
  }
}
function packageFindings(file: string, text: string, all: string[], out: SecurityFinding[]): void {
  let pkg: { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  try { pkg = JSON.parse(text); } catch { out.push({ id: 'SEC-PACKAGE-UNREADABLE', severity: 'info', category: 'dependency', file, line: 1, evidence: 'package.json is not valid JSON', advice: 'Fix the JSON so dependencies can be checked.' }); return; }
  for (const key of ['preinstall', 'install', 'postinstall']) if (pkg.scripts?.[key]) out.push({ id: 'SEC-INSTALL-SCRIPT', severity: 'medium', category: 'dependency', file, line: lineOf(text, text.indexOf(key)), evidence: clip(`${key}: ${pkg.scripts[key]}`), advice: 'Install scripts run on every install; keep them out unless needed and install with scripts disabled.' });
  for (const [group, deps] of [['dependencies', pkg.dependencies], ['devDependencies', pkg.devDependencies]] as const) for (const [name, range] of Object.entries(deps ?? {})) {
    if (/^(?:\*|latest|x|)$/.test(range) || /^(?:git|github|https?):/i.test(range) || /^[^/]+\/[^/]+$/.test(range) && !range.startsWith('@')) out.push({ id: 'SEC-DEP-UNPINNED', severity: 'medium', category: 'dependency', file, line: lineOf(text, text.indexOf(`"${name}"`)), evidence: clip(`${group}: ${name}@${range}`), advice: 'Pin an exact version from the registry so the same code is installed every time.' });
  }
  if (!all.some((p) => /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(p))) out.push({ id: 'SEC-NO-LOCKFILE', severity: 'low', category: 'dependency', file, line: 1, evidence: 'no lockfile among the declared files', advice: 'Add and commit a lockfile so installs are repeatable.' });
}
export function auditScope(scope: ScopeFile, files: Readonly<Record<string, string>>): SecurityReport {
  const scopeProblems = validateScope(scope);
  const report: SecurityReport = { scopeName: String(scope?.name ?? ''), scopeProblems, findings: [], skipped: [], filesRead: 0, limits: LIMITS };
  if (scopeProblems.length) { for (const p of Object.keys(files)) report.skipped.push({ path: p, reason: 'scope is not valid; nothing was read' }); return report; }
  const deny = scope.denyPaths ?? []; const readable: string[] = [];
  for (const path of Object.keys(files).sort()) {
    if (path.startsWith('/') || path.includes('\\') || path.split('/').includes('..')) { report.skipped.push({ path, reason: 'unsafe path' }); continue; }
    if (deny.some((d) => within(path, d))) { report.skipped.push({ path, reason: 'denied by the scope file' }); continue; }
    if (!scope.allowPaths.some((a) => within(path, a))) { report.skipped.push({ path, reason: 'outside the declared scope; not read' }); continue; }
    if (typeof files[path] !== 'string' || (files[path] as string).length > 1024 * 1024) { report.skipped.push({ path, reason: 'not text or larger than 1 MiB' }); continue; }
    readable.push(path);
  }
  for (const path of readable) {
    const text = files[path] as string; report.filesRead += 1;
    for (const rule of RULES) {
      if (!rule.files.test(path)) continue;
      const global = new RegExp(rule.test.source, rule.test.flags.includes('g') ? rule.test.flags : `${rule.test.flags}g`); let m: RegExpExecArray | null; let seen = 0;
      while ((m = global.exec(text)) !== null && seen < 5) {
        const lineStart = text.lastIndexOf('\n', m.index) + 1; const lineEnd = text.indexOf('\n', m.index); const line = text.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
        if (rule.skipIf?.test(line)) continue;
        report.findings.push({ id: rule.id, severity: rule.severity, category: rule.category, file: path, line: lineOf(text, m.index), evidence: rule.category === 'secret' ? clip(line.replace(m[0], '[secret hidden]')) : clip(line), advice: rule.advice }); seen += 1;
        if (m[0].length === 0) global.lastIndex += 1;
      }
    }
    if (/AndroidManifest\.xml$/.test(path)) manifestFindings(path, text, report.findings);
    if (/(?:^|\/)package\.json$/.test(path)) packageFindings(path, text, readable, report.findings);
  }
  const rank = { high: 0, medium: 1, low: 2, info: 3 } as const;
  report.findings.sort((a, b) => rank[a.severity] - rank[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
  return report;
}

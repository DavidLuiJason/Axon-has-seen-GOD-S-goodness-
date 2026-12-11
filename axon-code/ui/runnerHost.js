// Loads the TypeScript compiler only when a project really needs it (imports, TypeScript or tests).
import {linkProject, isTestFile, isRunnableFile, readTestReport, isReportLine} from '../dist/runner/projectRunner.js';
export {isTestFile, isRunnableFile, readTestReport, isReportLine};
let loading;
function inject(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src; script.onload = () => resolve(window.ts); script.onerror = () => { script.remove(); reject(new Error(src)); };
    document.head.append(script);
  });
}
function loadCompiler() {
  loading ??= inject('./typescript.js').catch(() => inject('../node_modules/typescript/lib/typescript.js'))
    .catch(() => { loading = undefined; throw new Error('The code compiler could not be loaded.'); });
  return loading;
}
/** A plain single script with no imports runs exactly as written. */
export const needsLinking = (path, source) => !/\.(?:js|mjs|cjs)$/i.test(path) || /\b(?:import|export)\b|\brequire\s*\(|module\.exports/.test(source);
export async function link(files, entries, mode) {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  const result = linkProject({files, entries, mode, compiler: await loadCompiler(), nonce});
  return {...result, nonce};
}

/** Formats JSON, JavaScript and TypeScript. Returns null for anything else. */
export async function format(path, text) {
  if (/\.json$/i.test(path)) return `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
  if (!/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(path)) return null;
  const ts = await loadCompiler();
  const host = {getScriptFileNames: () => ['f.ts'], getScriptVersion: () => '1', getScriptSnapshot: (name) => name === 'f.ts' ? ts.ScriptSnapshot.fromString(text) : undefined, getCurrentDirectory: () => '/', getCompilationSettings: () => ({allowJs: true}), getDefaultLibFileName: () => 'lib.d.ts', fileExists: (name) => name === 'f.ts', readFile: (name) => name === 'f.ts' ? text : undefined};
  const service = ts.createLanguageService(host);
  const edits = service.getFormattingEditsForDocument('f.ts', {indentSize: 2, tabSize: 2, convertTabsToSpaces: true, newLineCharacter: '\n', insertSpaceAfterCommaDelimiter: true, insertSpaceAfterSemicolonInForStatements: true, insertSpaceBeforeAndAfterBinaryOperators: true, insertSpaceAfterKeywordsInControlFlowStatements: true, insertSpaceAfterOpeningAndBeforeClosingNonemptyBraces: true, semicolons: 'ignore'});
  let out = text;
  for (const edit of [...edits].sort((a, b) => b.span.start - a.span.start)) out = out.slice(0, edit.span.start) + edit.newText + out.slice(edit.span.start + edit.span.length);
  return out;
}

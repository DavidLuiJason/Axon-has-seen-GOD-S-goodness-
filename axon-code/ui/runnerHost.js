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

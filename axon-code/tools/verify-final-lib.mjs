// CX7-S5: the one honest verdict. Pure function so it can be tested; tools/verify-final.mjs runs the real checks and calls it.
// Ladder: FAIL < PASS_NODE_ONLY < PASS_BROWSER < PASS_PHONE. A higher rung needs REAL evidence rows, never a hopeful word.
export const BROWSER_RE = /browser|indexeddb|codemirror|xterm|workbench-live|pyodide-browser|python-browser/i;
export const PHONE_RE = /android|device|phone|saf-|foreground-service|webview/i;
export function decideVerdict(director, registry) {
  const caps = Array.isArray(registry?.capabilities) ? registry.capabilities : [];
  const rows = (re) => caps.filter((c) => re.test(c.id));
  const tally = (list) => ({ total: list.length, tested: list.filter((c) => c.status === 'TESTED').length, notRun: list.filter((c) => c.status === 'NOT RUN').length, blocked: list.filter((c) => c.status === 'BLOCKED' || c.status === 'NOT IMPLEMENTED').length, built: list.filter((c) => c.status === 'BUILT').length });
  const browser = tally(rows(BROWSER_RE)); const phone = tally(rows(PHONE_RE)); const all = tally(caps);
  const reasons = [];
  if (!director || director.status === 'FAIL') { reasons.push('the Director verification failed or did not run'); return { verdict: 'FAIL', reasons, browser, phone, all }; }
  if (director.status === 'BLOCKED') reasons.push('clean install is still BLOCKED');
  let verdict = 'PASS_NODE_ONLY';
  if (browser.total > 0 && browser.tested === browser.total) verdict = 'PASS_BROWSER'; else reasons.push(`${browser.total - browser.tested} of ${browser.total} browser capabilities are not TESTED`);
  if (verdict === 'PASS_BROWSER') { if (phone.total > 0 && phone.tested === phone.total) verdict = 'PASS_PHONE'; else reasons.push(`${phone.total - phone.tested} of ${phone.total} phone capabilities are not TESTED`); }
  return { verdict, reasons, browser, phone, all };
}
export const summarise = (r) => `${r.verdict}: ${r.all.tested} of ${r.all.total} capabilities TESTED (Node, browser or phone as listed); browser ${r.browser.tested}/${r.browser.total}; phone ${r.phone.tested}/${r.phone.total}.${r.reasons.length ? ' Why not higher: ' + r.reasons.join('; ') + '.' : ''}`;

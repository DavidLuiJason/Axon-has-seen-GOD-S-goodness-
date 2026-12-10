// Restore points, Check, and "Write code" with review. The workbench passes in what these need.
import {readCode, languageFromName} from '../dist/reader/codeReader.js';
import {runCoderLoop} from '../dist/coder/coderLoop.js';
import {TEMPLATES, templateCoder} from '../dist/coder/templates.js';
import {compareFiles, renderChanges, MAX_POINTS} from './changes.js';
import * as runner from './runnerHost.js';

export function installReviewTools(host) {
  const $ = (id) => document.getElementById(id);
  const done = (request) => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  const finished = (tx) => new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Storage operation failed.')); });
  const guard = (action) => () => void Promise.resolve(action()).catch((error) => { host.toast(error.message); host.output(error.message); });
  const need = () => { if (!host.project()) throw new Error('Open a project first.'); };
  const panel = $('changesList');
  // A separate database, so existing project storage needs no migration.
  let pointsStore;
  const database = () => pointsStore ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('axon-code-restore-points', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('points', {keyPath: 'id'});
    request.onsuccess = () => resolve(request.result); request.onerror = () => { pointsStore = undefined; reject(request.error); };
  });

  async function points() {
    const all = await done((await database()).transaction('points', 'readonly').objectStore('points').getAll());
    return all.filter((point) => point.projectId === host.project().id).sort((a, b) => b.order - a.order);
  }
  async function createPoint(name) {
    need(); await host.saveAll();
    const files = await host.listFiles();
    const existing = await points();
    const order = (existing[0]?.order ?? 0) + 1;
    const tx = (await database()).transaction('points', 'readwrite'); const store = tx.objectStore('points');
    store.put({id: `${host.project().id}:${order}`, projectId: host.project().id, order, name: String(name || 'Restore point').slice(0, 60), createdAt: Date.now(), files});
    for (const old of existing.slice(MAX_POINTS - 1)) store.delete(old.id);
    await finished(tx);
    await drawPoints();
  }
  async function restorePoint(point) {
    if (!confirm(`Return every file to "${point.name}"? The present state is saved as a restore point first.`)) return;
    await createPoint(`Before returning to ${point.name}`);
    const current = await host.listFiles();
    const keep = new Set(point.files.map((file) => file.path));
    // One transaction: the project is either fully returned or not changed at all.
    const tx = host.db().transaction('files', 'readwrite'); const store = tx.objectStore('files');
    for (const file of current) if (!keep.has(file.path)) store.put({...file, deleted: true, deletedAt: Date.now()});
    for (const file of point.files) {
      const now = current.find((item) => item.path === file.path);
      store.put({...file, revision: (now?.revision ?? file.revision) + 1, updatedAt: Date.now(), deleted: false});
    }
    await finished(tx);
    await host.reload();
    panel.textContent = `Returned to "${point.name}".`;
  }
  async function drawPoints() {
    const target = $('pointsList'); target.replaceChildren();
    for (const point of await points()) {
      const row = document.createElement('div'); row.className = 'resource-row';
      const label = document.createElement('span'); label.textContent = `${point.name} · ${new Date(point.createdAt).toLocaleString()} · ${point.files.length} file(s)`;
      const compare = document.createElement('button'); compare.type = 'button'; compare.className = 'button small'; compare.textContent = 'Compare';
      compare.addEventListener('click', guard(async () => { await host.saveAll(); renderChanges(panel, compareFiles(point.files, await host.listFiles())); }));
      const restore = document.createElement('button'); restore.type = 'button'; restore.className = 'button small'; restore.textContent = 'Return to this';
      restore.addEventListener('click', guard(() => restorePoint(point)));
      row.append(label, compare, restore); target.append(row);
    }
  }

  function check() {
    const path = host.activePath();
    if (!path) throw new Error('Open a file first.');
    const language = languageFromName(path);
    const target = $('problemsText'); target.replaceChildren(); host.panel('problems');
    if (!language) { target.textContent = 'The checker does not read this file type.'; return; }
    const report = readCode(language, host.text());
    const head = document.createElement('div');
    head.textContent = report.findings.length ? `${report.findings.length} finding(s). CHECKED is certain; LIKELY needs your eye.` : 'No problems found by this checker. That is not proof the code works; run the tests.';
    target.append(head);
    for (const finding of report.findings) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'palette-command';
      button.textContent = `Line ${finding.line} · ${finding.label} · ${finding.message}`;
      button.addEventListener('click', () => host.gotoLine(finding.line));
      target.append(button);
    }
    for (const limit of report.limits) { const note = document.createElement('small'); note.textContent = limit; target.append(note); }
  }

  let proposal = null;
  function drawTemplateFields() {
    const id = $('templateSelect').value; const target = $('templateFields'); target.replaceChildren();
    const fields = {'csv-reader': [['delimiter', 'Separator', ',']], 'date-format': [['pattern', 'Date pattern', 'YYYY-MM-DD']], 'regex-from-examples': [['matches', 'Must match (one per line)', ''], ['nonMatches', 'Must NOT match (one per line)', '']]}[id] ?? [];
    for (const [name, label, value] of fields) {
      const wrap = document.createElement('label'); wrap.textContent = label;
      const input = document.createElement(name.endsWith('atches') ? 'textarea' : 'input'); input.dataset.param = name; input.value = value;
      wrap.append(input); target.append(wrap);
    }
  }
  const asTexts = (files) => Object.fromEntries(files.filter((file) => !file.bytes).map((file) => [file.path, file.content]));
  async function writeCode() {
    need(); await host.saveAll();
    const id = $('templateSelect').value; const params = {};
    for (const input of $('templateFields').querySelectorAll('[data-param]')) {
      const name = input.dataset.param;
      params[name] = name.endsWith('atches') ? input.value.split('\n').filter(Boolean) : input.value;
    }
    const stored = await host.listFiles(); const original = asTexts(stored);
    $('reviewActions').classList.add('hidden'); proposal = null; host.panel('changes'); panel.textContent = 'Writing on a copy and testing…';
    const result = await runCoderLoop({
      goal: id, files: original, template: {id, params}, coder: templateCoder, userApprovedRun: true,
      runner: {async run(files) {
        // Only the tests the proposal brought or changed decide whether it works.
        const entries = Object.keys(files).filter((path) => runner.isTestFile(path) && files[path] !== original[path]);
        const linked = await runner.link(new Map(Object.entries(files)), entries, 'test');
        if (!linked.ok) return {ran: entries.length ? 1 : 0, passed: 0, failed: entries.length ? 1 : 0, output: linked.problems.map((p) => p.message).join('\n')};
        const out = await host.sandbox(linked.script);
        const report = runner.readTestReport(out.report, linked.nonce);
        return report ? {ran: report.passed + report.failed, passed: report.passed, failed: report.failed, output: out.text} : {ran: 1, passed: 0, failed: 1, output: out.text};
      }}
    });
    const copy = Object.entries(result.workingCopy).map(([path, content]) => ({path, content}));
    const before = Object.entries(original).map(([path, content]) => ({path, content}));
    const changes = compareFiles(before, copy);
    renderChanges(panel, changes);
    const verdict = document.createElement('p'); verdict.id = 'reviewVerdict';
    verdict.textContent = result.status === 'CODER_DECLINED' ? 'This template could not do that with these values. Nothing was changed.' : result.message;
    panel.prepend(verdict);
    // Only tested code can be accepted.
    if (result.works && changes.length) {
      const binary = new Set(stored.filter((file) => file.bytes).map((file) => file.path));
      if (changes.some((change) => binary.has(change.path))) { verdict.textContent += ' It would replace a file that is not text, so it cannot be accepted.'; return; }
      proposal = {projectId: host.project().id, changes}; $('reviewActions').classList.remove('hidden');
    }
  }
  async function accept() {
    need();
    if (!proposal || proposal.projectId !== host.project().id) throw new Error('There is nothing to accept for this project.');
    await host.saveAll();
    const current = asTexts(await host.listFiles());
    if (proposal.changes.some((change) => (current[change.path] ?? '') !== change.before)) throw new Error('A file changed since this was tested. Write the code again.');
    await createPoint('Before accepting written code');
    for (const change of proposal.changes) await host.writeFile(change.path, change.after);
    proposal = null; $('reviewActions').classList.add('hidden');
    await host.reload();
    panel.textContent = 'Accepted. The earlier state is in Restore points.';
  }

  $('templateSelect').replaceChildren(...TEMPLATES.map((template) => { const option = document.createElement('option'); option.value = template.id; option.textContent = template.title; return option; }));
  $('templateSelect').addEventListener('change', drawTemplateFields); drawTemplateFields();
  $('checkButton').addEventListener('click', guard(check));
  $('pointButton').addEventListener('click', guard(async () => { await createPoint($('pointName').value); $('pointName').value = ''; host.toast('Restore point saved'); }));
  $('writeCodeButton').addEventListener('click', guard(writeCode));
  $('acceptButton').addEventListener('click', guard(accept));
  $('rejectButton').addEventListener('click', () => { proposal = null; $('reviewActions').classList.add('hidden'); panel.textContent = 'Rejected. Your files were not changed.'; });
  document.querySelector('[data-panel="changes"]').addEventListener('click', guard(async () => { host.panel('changes'); if (host.project()) await drawPoints(); }));
  return {createPoint, reset: () => { proposal = null; $('reviewActions').classList.add('hidden'); panel.replaceChildren(); $('pointsList').replaceChildren(); }};
}

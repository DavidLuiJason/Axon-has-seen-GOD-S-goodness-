// Restore points, Check, and "Write code" with review. The workbench passes in what these need.
import {readCode, languageFromName} from '../dist/reader/codeReader.js';
import {runCoderLoop} from '../dist/coder/coderLoop.js';
import {TEMPLATES, templateCoder} from '../dist/coder/templates.js';
import {BLOCKS, blocksCoder, validateSpec, normaliseExpected} from '../dist/coder/blocks.js';
import {redactSensitiveText} from '../dist/security/secretRedactor.js';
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

  async function formatFile() {
    const path = host.activePath(); if (!path) throw new Error('Open a file first.');
    const before = host.text();
    const after = await runner.format(path, before);
    if (after === null) throw new Error('Formatting is available for JSON, JavaScript and TypeScript files.');
    if (after === before) { host.toast('Already formatted'); return; }
    host.setText(after); host.toast('Formatted. Undo brings the old text back.');
  }
  async function replaceAll() {
    need(); const find = $('searchInput').value; const replacement = $('replaceInput').value;
    if (!find) throw new Error('Type what to find in the search box first.');
    await host.saveAll();
    const files = (await host.listFiles()).filter((file) => !file.bytes && file.content.includes(find));
    const total = files.reduce((n, file) => n + file.content.split(find).length - 1, 0);
    if (!total) throw new Error('Nothing matches.');
    if (!confirm(`Replace ${total} match(es) in ${files.length} file(s)? A restore point is saved first.`)) return;
    await createPoint(`Before replacing "${find.slice(0, 20)}"`);
    for (const file of files) await host.writeFile(file.path, file.content.split(find).join(replacement));
    await host.reload(); host.toast(`Replaced ${total} match(es). Compare with the restore point to review.`);
  }

  let proposal = null;
  let chosen = [];
  const field = (label, element) => { const wrap = document.createElement('label'); wrap.textContent = label; wrap.append(element); return wrap; };
  const make = (tag, attrs = {}) => Object.assign(document.createElement(tag), attrs);
  function drawBlocksFields(target) {
    target.append(field('Name of the function (one word)', make('input', {value: 'solve', id: 'blocksName', maxLength: 31})));
    const source = make('select', {id: 'blocksSource'});
    for (const [value, text] of [['lines', 'Lines of text'], ['numbers', 'Numbers'], ['csv', 'A table (CSV with a header)'], ['json', 'A JSON list']]) source.append(make('option', {value, textContent: text}));
    target.append(field('What goes in', source));
    const list = make('ol', {id: 'blocksSteps'}); target.append(list);
    const pick = make('select', {id: 'blocksPick'}); for (const block of BLOCKS) pick.append(make('option', {value: block.id, textContent: block.title}));
    const value = make('input', {id: 'blocksValue', placeholder: 'value, if the step needs one'});
    const add = make('button', {type: 'button', className: 'button small', textContent: 'Add step'});
    const redraw = () => {
      list.replaceChildren();
      chosen.forEach((step, i) => {
        const item = make('li'); const info = BLOCKS.find((b) => b.id === step.block);
        item.append(`${info.title}${step.value ? ': ' + step.value : ''} `);
        for (const [text, move] of [['↑', -1], ['↓', 1], ['Remove', 0]]) {
          const b = make('button', {type: 'button', className: 'button small ghost', textContent: text});
          b.addEventListener('click', () => { if (!move) chosen.splice(i, 1); else if (chosen[i + move]) [chosen[i], chosen[i + move]] = [chosen[i + move], chosen[i]]; redraw(); });
          item.append(b);
        }
        list.append(item);
      });
    };
    add.addEventListener('click', () => { chosen.push({block: pick.value, ...(value.value ? {value: value.value} : {})}); value.value = ''; redraw(); });
    target.append(field('Add a step', pick), value, add);
    const finish = make('select', {id: 'blocksFinish'});
    for (const [v, t] of [['list', 'The list'], ['count', 'How many'], ['sum', 'The sum'], ['average', 'The average'], ['min', 'The smallest'], ['max', 'The largest'], ['join', 'One text, joined']]) finish.append(make('option', {value: v, textContent: t}));
    target.append(field('What comes out', finish), field('Join with (only for joined text)', make('input', {id: 'blocksJoin', value: ', '})));
    target.append(field('One example: what goes in', make('textarea', {id: 'blocksIn', rows: 4})), field('The answer you expect for it (a list like ["a","b"], a number, or plain text)', make('textarea', {id: 'blocksOut', rows: 2})));
  }
  function blocksSpec() {
    return {name: $('blocksName').value, source: $('blocksSource').value, steps: chosen.map((step) => ({...step})), finish: $('blocksFinish').value, joinWith: $('blocksJoin').value, exampleInput: $('blocksIn').value, expectedOutput: normaliseExpected($('blocksOut').value)};
  }
  function drawTemplateFields() {
    const id = $('templateSelect').value; const target = $('templateFields'); target.replaceChildren();
    if (id === 'building-blocks') { drawBlocksFields(target); return; }
    const fields = {'csv-reader': [['delimiter', 'Separator', ',']], 'date-format': [['pattern', 'Date pattern', 'YYYY-MM-DD']], 'regex-from-examples': [['matches', 'Must match (one per line)', ''], ['nonMatches', 'Must NOT match (one per line)', '']]}[id] ?? [];
    for (const [name, label, value] of fields) {
      const wrap = document.createElement('label'); wrap.textContent = label;
      const input = document.createElement(name.endsWith('atches') ? 'textarea' : 'input'); input.dataset.param = name; input.value = value;
      wrap.append(input); target.append(wrap);
    }
  }
  const asTexts = (files) => Object.fromEntries(files.filter((file) => !file.bytes).map((file) => [file.path, file.content]));
  const textOf = (record) => `${record.path}`;
  async function propose({goal, coder, template, allTests, notes = []}) {
    need(); await host.saveAll();
    const stored = await host.listFiles(); const original = asTexts(stored);
    $('reviewActions').classList.add('hidden'); proposal = null; host.panel('changes'); panel.textContent = 'Writing on a copy and testing…';
    const result = await runCoderLoop({
      goal, files: original, ...(template ? {template} : {}), coder, userApprovedRun: true,
      runner: {async run(files) {
        // Own templates: only the tests they brought decide. Outside answers: every test in the project must pass.
        const entries = Object.keys(files).filter((path) => runner.isTestFile(path) && (allTests || files[path] !== original[path]));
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
    verdict.textContent = result.status === 'CODER_DECLINED' ? 'Nothing could be written from this. Nothing was changed.' : result.message;
    for (const note of notes) verdict.textContent += ` ${note}`;
    const touched = changes.filter((change) => change.kind !== 'added' && runner.isTestFile(change.path));
    if (touched.length) verdict.textContent += ` WARNING: this changes a test that already existed (${touched.map(textOf).join(', ')}). Read the change before accepting.`;
    panel.prepend(verdict);
    // Only tested code can be accepted.
    if (result.works && changes.length) {
      const binary = new Set(stored.filter((file) => file.bytes).map((file) => file.path));
      if (changes.some((change) => binary.has(change.path))) { verdict.textContent += ' It would replace a file that is not text, so it cannot be accepted.'; return; }
      proposal = {projectId: host.project().id, changes}; $('reviewActions').classList.remove('hidden');
    }
  }
  async function writeCode() {
    const id = $('templateSelect').value;
    if (id === 'building-blocks') {
      const spec = blocksSpec(); const problem = validateSpec(spec);
      if (problem) throw new Error(problem);
      return propose({goal: spec.name, coder: blocksCoder, template: {id, params: spec}, allTests: false});
    }
    const params = {};
    for (const input of $('templateFields').querySelectorAll('[data-param]')) {
      const name = input.dataset.param;
      params[name] = name.endsWith('atches') ? input.value.split('\n').filter(Boolean) : input.value;
    }
    return propose({goal: id, coder: templateCoder, template: {id, params}, allTests: false});
  }

  // Outside AI: AXON never contacts it. The owner copies the prompt out and pastes the answer back in.
  async function makePrompt() {
    need(); await host.saveAll();
    const goal = $('outsideGoal').value.trim(); if (!goal) throw new Error('Write what you want first.');
    const files = (await host.listFiles()).filter((file) => !file.bytes && file.content.length < 20000);
    let budget = 60000; const parts = [];
    for (const file of files) { if (file.content.length > budget) break; budget -= file.content.length; parts.push(`=== FILE: ${file.path} ===\n${redactSensitiveText(file.content, 'exports')}\n=== END ===`); }
    $('outsidePrompt').value = `I have a small JavaScript or TypeScript project. ${goal}\n\nRules:\n- Reply ONLY with whole files, each written exactly like this:\n=== FILE: path/name.js ===\n(the whole file)\n=== END ===\n- Include at least one test file named like name.test.js. Tests use only: import test from 'node:test'; import assert from 'node:assert/strict'.\n- Do not use outside packages. Do not change existing tests to make them pass.\n- No text outside the file blocks.\n\nMy project files (secrets were removed):\n${parts.join('\n') || '(no files yet)'}\n`;
    host.toast('Prompt ready: copy it to ChatGPT or Grok');
  }
  function parseAnswer(text) {
    const files = {};
    for (const match of text.matchAll(/^=== FILE: (.+?) ===\r?\n([\s\S]*?)\r?\n=== END ===/gm)) {
      let body = match[2]; const fence = body.match(/^```[a-z]*\r?\n([\s\S]*?)\r?\n```\s*$/i); if (fence) body = fence[1];
      files[match[1].trim()] = body + '\n';
    }
    return files;
  }
  async function testAnswer() {
    const files = parseAnswer($('outsideAnswer').value);
    if (!Object.keys(files).length) throw new Error('No files found. Each file must start with "=== FILE: path ===" and end with "=== END ===".');
    const coder = {id: 'outside-answer', kind: 'outside-model', needsPermission: false, async propose() { return {files, note: 'Pasted from an outside AI.'}; }};
    return propose({goal: $('outsideGoal').value || 'Outside answer', coder, allTests: true, notes: ['The code and its tests both came from outside AXON. Read the tests: they are only as good as what they check.']});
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

  $('templateSelect').replaceChildren(...[{id: 'building-blocks', title: 'Build from steps'}, ...TEMPLATES].map((template) => { const option = document.createElement('option'); option.value = template.id; option.textContent = template.title; return option; }));
  $('templateSelect').addEventListener('change', drawTemplateFields); drawTemplateFields();
  $('checkButton').addEventListener('click', guard(check));
  $('formatButton').addEventListener('click', guard(formatFile));
  $('replaceButton').addEventListener('click', guard(replaceAll));
  $('pointButton').addEventListener('click', guard(async () => { await createPoint($('pointName').value); $('pointName').value = ''; host.toast('Restore point saved'); }));
  $('writeCodeButton').addEventListener('click', guard(writeCode));
  $('promptButton').addEventListener('click', guard(makePrompt));
  $('copyPromptButton').addEventListener('click', guard(async () => { await navigator.clipboard.writeText($('outsidePrompt').value); host.toast('Copied'); }));
  $('answerButton').addEventListener('click', guard(testAnswer));
  $('acceptButton').addEventListener('click', guard(accept));
  $('rejectButton').addEventListener('click', () => { proposal = null; $('reviewActions').classList.add('hidden'); panel.textContent = 'Rejected. Your files were not changed.'; });
  document.querySelector('[data-panel="changes"]').addEventListener('click', guard(async () => { host.panel('changes'); if (host.project()) await drawPoints(); }));
  return {createPoint, reset: () => { proposal = null; $('reviewActions').classList.add('hidden'); panel.replaceChildren(); $('pointsList').replaceChildren(); }};
}

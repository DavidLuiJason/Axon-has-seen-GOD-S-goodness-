import {planFileOperation} from '../dist/workbench/fileOperations.js';
import {BrowserOpaqueWorkerProvider} from '../dist/runtime/browserOpaqueWorkerProvider.js';
import {BrowserJobService} from './browserJobs.js';
import {RunDispatcher} from './runDispatcher.js';
import {classify, fileBytes, unzip, imageDataUrl, searchFiles, MAX_FILE_BYTES} from './projectIO.js';
import * as runner from './runnerHost.js';
import {installReviewTools} from './reviewTools.js';
import {startPython} from './pythonHost.js';
const DB_NAME = 'axon-code-direct-workbench';
const DB_VERSION = 1;
const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;
const $ = (id) => document.getElementById(id);
const dialogs = ['projectDialog', 'newFileDialog', 'paletteDialog', 'exportDialog', 'infoDialog'];
let db;
let activeProject = null;
let activePath = null;
let openTabs = [];
let buffers = new Map();
let deletedFile = null;
let toastTimer;
const legacyEditor = $('editor');
let codeEditor;
let terminalEngine;
let browserWorkerProvider;
let activeRun = null;
let browserJobs;
let runDispatcher = null;
let reviewTools;
let pythonRun = null;
function setEditorValue(value) {
  legacyEditor.value = String(value ?? '');
  codeEditor?.setValue(legacyEditor.value);
  updateCursorStatus();
}

function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2600);
}
const engineAdapters = window.AXONCodeEngines;
if (!engineAdapters || typeof engineAdapters.mountCodeMirror !== 'function' || typeof engineAdapters.mountXterm !== 'function') {
  throw new Error('Required CodeMirror 6 and xterm.js engine bootstrap is unavailable; no editor or terminal fallback is provided.');
}
codeEditor = engineAdapters.mountCodeMirror({
  parent: $('editorHost'),
  initialText: '',
  onChange(text) {
    legacyEditor.value = text;
    legacyEditor.dispatchEvent(new Event('input', {bubbles:true}));
    updateCursorStatus();
  }
});
legacyEditor.hidden = true;
legacyEditor.setAttribute('aria-hidden','true');
terminalEngine = engineAdapters.mountXterm($('terminalHost'), {onStatus: message => {
  $('terminalStatus').textContent = message;
}});
window.axonCodeWorkbench = {
  connectTerminal(session) {
    const host = window.axonCodeHost;
    if (!host || typeof host.startTerminal !== 'function') throw new Error('Trusted host terminal service is not connected.');
    return Promise.resolve(host.startTerminal(session)).then(connection => terminalEngine.connect(connection));
  }
};

function safePath(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 240 || raw.includes('\\') || raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) return null;
  const parts = raw.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || /[\u0000-\u001f\u007f]/.test(part))) return null;
  if (parts.some((part) => part.endsWith('.') || part.endsWith(' ') || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i.test(part))) return null;
  return parts.join('/');
}
function makeId() { return `user-${Date.now().toString(36)}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`; }
function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains('projects')) database.createObjectStore('projects', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('files')) database.createObjectStore('files', { keyPath: ['projectId', 'path'] });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened.'));
  });
}
function openJobDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('axon-code-browser-jobs', 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('jobs')) request.result.createObjectStore('jobs', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Browser jobs database could not be opened.'));
  });
}
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}
async function storePut(store, value) {
  const transaction = db.transaction(store, 'readwrite');
  const result = requestResult(transaction.objectStore(store).put(value));
  await result;
  await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); });
}
async function listProjects() {
  const transaction = db.transaction('projects', 'readonly');
  const rows = await requestResult(transaction.objectStore('projects').getAll());
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}
async function listFiles(projectId = activeProject?.id) {
  if (!projectId) return [];
  const transaction = db.transaction('files', 'readonly');
  const rows = await requestResult(transaction.objectStore('files').getAll());
  return rows.filter((row) => row.projectId === projectId && !row.deleted).sort((a, b) => a.path.localeCompare(b.path));
}
async function readFile(projectId, path) {
  const transaction = db.transaction('files', 'readonly');
  return (await requestResult(transaction.objectStore('files').get([projectId, path]))) ?? null;
}
async function writeFile(path, content, expectedRevision, bytes) {
  if (!activeProject) throw new Error('Create or open a project first.');
  const canonical = safePath(path);
  if (!canonical) throw new Error('File path is unsafe or non-portable.');
  if (new TextEncoder().encode(content).byteLength > MAX_TEXT_FILE_BYTES) throw new Error('Text file exceeds the 2 MiB editor limit.');
  const projectId = activeProject.id;
  const transaction = db.transaction('files', 'readwrite');
  const store = transaction.objectStore('files');
  const request = store.get([projectId, canonical]);
  const saved = await new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const previous = request.result ?? null;
      if (expectedRevision !== undefined && (previous?.revision ?? 0) !== expectedRevision) {
        const error = new Error('Save conflict: this file changed outside the current editor. Reopen it before saving again.');
        try { transaction.abort(); } catch {}
        reject(error);
        return;
      }
      const record = { projectId, path: canonical, content, ...(bytes ? { bytes } : {}), sizeBytes: bytes ? bytes.byteLength : new TextEncoder().encode(content).byteLength, updatedAt: Date.now(), revision: (previous?.revision ?? 0) + 1, deleted: false };
      store.put(record);
      resolve(record);
    };
    request.onerror = () => reject(request.error ?? new Error('File save read failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('File save transaction aborted.'));
    transaction.onerror = () => reject(transaction.error ?? new Error('File save transaction failed.'));
  });
  await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error ?? new Error('File save transaction aborted.')); });
  activeProject = { ...activeProject, updatedAt: Date.now() };
  await storePut('projects', activeProject);
  return saved;
}
async function createProject(name) {
  const cleaned = name.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 80);
  if (!cleaned) throw new Error('Project name is required.');
  const project = { id: makeId(), name: cleaned, createdAt: Date.now(), updatedAt: Date.now(), schema: 'axon-direct-browser-project/v1' };
  await storePut('projects', project);
  await storePut('files', { projectId: project.id, path: 'README.md', content: `# ${cleaned}\n\nCreated in the direct-user AXON Code Workbench.\n`, sizeBytes: new TextEncoder().encode(`# ${cleaned}`).byteLength, updatedAt: Date.now(), revision: 1, deleted: false });
  await openProject(project.id);
}
async function openProject(projectId) {
  const projects = await listProjects();
  const project = projects.find((row) => row.id === projectId);
  if (!project) throw new Error('Project could not be found in this browser profile.');
  if (buffers.size && [...buffers.values()].some((buffer) => buffer.dirty)) {
    if (!confirm('There are unsaved changes. Discard them and open another project?')) return;
  }
  activeProject = project;
  reviewTools?.reset();
  activePath = null;
  openTabs = [];
  buffers = new Map();
  deletedFile = null;
  $('projectName').textContent = project.name;
  $('explorerProject').textContent = project.name;
  $('trustBadge').textContent = 'UNTRUSTED';
  await renderExplorer();
  renderTabs();
  updateButtons();
  updateOutput(`Opened project "${project.name}".\nProject trust: UNTRUSTED. Viewing and editing files is allowed; no project scripts are run automatically.`);
}
async function renderExplorer() {
  const tree = $('fileTree');
  const files = await listFiles();
  tree.replaceChildren(); // after the read, so two renders running together cannot list a file twice
  if (!files.length) { tree.innerHTML = '<div class="empty-state">This project has no files yet. Use + to create one or Add files to import.</div>'; return; }
  const folders = new Set();
  for (const file of files) {
    const segments = file.path.split('/');
    for (let index = 1; index < segments.length; index++) folders.add(segments.slice(0, index).join('/'));
  }
  const rows = [...folders].map((path) => ({ path, directory: true })).concat(files.map((file) => ({ path: file.path, directory: false })));
  rows.sort((a, b) => a.path.localeCompare(b.path) || Number(b.directory) - Number(a.directory));
  for (const row of rows) {
    const button = document.createElement('button');
    button.className = `tree-row${!row.directory && row.path === activePath ? ' active' : ''}`;
    button.style.paddingLeft = `${9 + Math.max(0, row.path.split('/').length - 1) * 12}px`;
    button.innerHTML = `<span class="tree-icon">${row.directory ? '▸' : '◇'}</span><span></span>`;
    button.lastElementChild.textContent = row.directory ? row.path.split('/').at(-1) : row.path.split('/').at(-1);
    if (!row.directory) {
      const buffer = buffers.get(row.path);
      if (buffer?.dirty) { const dot = document.createElement('span'); dot.className = 'dirty-dot'; dot.textContent = '●'; button.append(dot); }
      button.addEventListener('click', () => openFile(row.path));
    } else button.disabled = true;
    tree.append(button);
  }
}
async function openFile(path) {
  if (!activeProject) return;
  const file = await readFile(activeProject.id, path);
  if (!file || file.deleted) { toast('File no longer exists.'); return; }
  if (file.bytes) { toast(`${path} is not a text file. It is kept unchanged and included in exports.`); return; }
  if (!buffers.has(path)) buffers.set(path, { content: file.content, savedContent: file.content, dirty: false, revision: file.revision });
  if (!openTabs.includes(path)) openTabs.push(path);
  activePath = path;
  try { localStorage.setItem(`axon-code-last:${activeProject.id}`, path); } catch {}
  $('editor').disabled = false;
  setEditorValue(buffers.get(path).content);
  updateLanguage(path);
  updateCursorStatus();
  renderTabs();
  await renderExplorer();
  updateButtons();
  $('editorStatus').textContent = 'Opened from this browser workspace';
}
function renderTabs() {
  const tabs = $('tabs'); tabs.replaceChildren();
  if (!openTabs.length) { const placeholder = document.createElement('div'); placeholder.className = 'tab-placeholder'; placeholder.textContent = 'No open files'; tabs.append(placeholder); return; }
  for (const path of openTabs) {
    const button = document.createElement('div'); button.className = `tab${path === activePath ? ' active' : ''}`;
    const label = document.createElement('span'); label.textContent = path;
    const buffer = buffers.get(path);
    if (buffer?.dirty) label.textContent += ' •';
    const close = document.createElement('button'); close.type = 'button'; close.textContent = '×'; close.setAttribute('aria-label', `Close ${path}`);
    close.addEventListener('click', (event) => { event.stopPropagation(); closeTab(path); });
    button.append(label, close); button.addEventListener('click', () => openFile(path)); tabs.append(button);
  }
}
function closeTab(path) {
  const buffer = buffers.get(path);
  if (buffer?.dirty && !confirm(`Close ${path} with unsaved changes?`)) return;
  buffers.delete(path); openTabs = openTabs.filter((item) => item !== path);
  if (activePath === path) {
    activePath = openTabs.at(-1) ?? null;
    if (activePath) void openFile(activePath);
    else { setEditorValue(''); $('editor').disabled = true; }
  }
  renderTabs(); updateButtons();
}
function updateButtons() {
  const hasProject = Boolean(activeProject); const hasFile = Boolean(activePath);
  $('newFileButton').disabled = !hasProject; $('saveButton').disabled = !hasFile; $('saveAllButton').disabled = !hasProject;
  $('deleteButton').disabled = !hasFile; $('runButton').disabled = !hasFile || Boolean(activeRun) || Boolean(pythonRun); $('renameButton').disabled = !hasFile; $('moveButton').disabled = !hasFile; $('undoDeleteButton').disabled = !deletedFile; $('previewButton').disabled = !hasProject; $('testButton').disabled = !hasProject || Boolean(activeRun) || Boolean(pythonRun); $('exportButton').disabled = !hasProject;
  for (const id of ['clearEditorButton','selectAllButton','copyButton','cutButton','pasteButton','downloadButton','shareButton']) $(id).disabled = !hasFile;
}
function updateLanguage(path) {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const names = { js: 'JavaScript', mjs: 'JavaScript module', cjs: 'CommonJS', ts: 'TypeScript', tsx: 'TypeScript JSX', jsx: 'JavaScript JSX', py: 'Python', cpp: 'C++', c: 'C', rs: 'Rust', java: 'Java', html: 'HTML', css: 'CSS', json: 'JSON', md: 'Markdown' };
  $('languageStatus').textContent = names[ext] ?? 'Plain text';
}
function updateCursorStatus() {
  const text = codeEditor?.value ?? $('editor').value;
  const count = text.split('\n').length;
  $('cursorStatus').textContent = `Ln ${count}, CodeMirror 6`;
  $('lineNumbers').textContent = Array.from({ length: count }, (_, index) => index + 1).join('\n');
}
function updateOutput(message, append = false) {
  if (append) $('outputText').textContent += `\n${message}`; else $('outputText').textContent = message;
  $('outputText').scrollTop = $('outputText').scrollHeight;
}
async function saveActive() {
  if (!activePath) return;
  const buffer = buffers.get(activePath); if (!buffer) return;
  const stored = await writeFile(activePath, buffer.content, buffer.revision);
  buffer.savedContent = buffer.content; buffer.dirty = false;
  buffer.revision = stored.revision;
  $('editorStatus').textContent = 'Saved'; renderTabs(); await renderExplorer(); updateButtons();
  updateOutput(`Saved ${activePath}.`);
}
async function saveAll() {
  for (const [path, buffer] of buffers) if (buffer.dirty) { const stored = await writeFile(path, buffer.content, buffer.revision); buffer.savedContent = buffer.content; buffer.dirty = false; buffer.revision = stored.revision; }
  renderTabs(); await renderExplorer(); updateButtons(); $('editorStatus').textContent = 'All open files saved'; updateOutput('All open files saved.');
}
async function newFile(path) {
  const canonical = safePath(path);
  if (!canonical) throw new Error('The file path is unsafe or non-portable.');
  const existing = await readFile(activeProject.id, canonical);
  if (existing && !existing.deleted) throw new Error('A file already exists at that path.');
  await writeFile(canonical, ''); await openFile(canonical); codeEditor.focus(); toast(`Created ${canonical}`);
}
async function deleteActive() {
  if (!activePath || !activeProject) return;
  const path = activePath;
  if (!confirm(`Move ${path} to the temporary undo area?`)) return;
  const file = await readFile(activeProject.id, path); if (!file || file.deleted) throw new Error('Cannot delete: the file no longer exists in the project store.');
  deletedFile = { ...file, deleted: false };
  await storePut('files', { ...file, deleted: true, deletedAt: Date.now() });
  closeTab(path); activePath = openTabs.at(-1) ?? null;
  if (activePath) await openFile(activePath); else { setEditorValue(''); $('editor').disabled = true; }
  await renderExplorer(); updateButtons(); toast(`Moved ${path} to undo area.`);
}
async function undoDelete() {
  if (!deletedFile || !activeProject) return;
  const current = await readFile(activeProject.id, deletedFile.path);
  if (current && !current.deleted) throw new Error('Cannot restore: another file now occupies this path.');
  await storePut('files', { ...deletedFile, deleted: false, revision: (current?.revision ?? 0) + 1, updatedAt: Date.now() });
  const restored = deletedFile.path; deletedFile = null; await openFile(restored); updateButtons(); toast(`Restored ${restored}`);
}
async function relocateActive(operation) {
  if (!activeProject || !activePath) throw new Error('Open a file first.');
  const currentBuffer = buffers.get(activePath);
  if (currentBuffer?.dirty) await saveActive();
  const destination = prompt(operation === 'rename' ? 'New filename in the same directory:' : 'New project-relative path:');
  if (destination === null) return;
  const paths = (await listFiles()).map(file => file.path);
  const plan = planFileOperation(operation, activePath, destination.trim(), paths);
  const sourceFile = await readFile(activeProject.id, plan.source);
  if (!sourceFile || sourceFile.deleted) throw new Error('Source file no longer exists.');
  const tx = db.transaction('files', 'readwrite'); const store = tx.objectStore('files');
  const destinationRequest = store.get([activeProject.id, plan.destination]);
  await new Promise((resolve, reject) => {
    destinationRequest.onsuccess = () => {
      const occupied = destinationRequest.result;
      if (occupied && !occupied.deleted) { tx.abort(); reject(new Error('Destination already exists.')); return; }
      const now = Date.now();
      store.put({...sourceFile, path:plan.destination, updatedAt:now, revision:(occupied?.revision ?? 0)+1, deleted:false});
      store.put({...sourceFile, deleted:true, deletedAt:now});
    };
    destinationRequest.onerror = () => reject(destinationRequest.error);
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error ?? new Error('File operation aborted.'));
  });
  const oldBuffer = buffers.get(plan.source);
  buffers.delete(plan.source);
  if (oldBuffer) buffers.set(plan.destination, {...oldBuffer, revision:(oldBuffer.revision ?? 0)+1});
  openTabs = openTabs.map(path => path === plan.source ? plan.destination : path);
  activePath = plan.destination;
  await openFile(plan.destination); await renderExplorer(); updateButtons();
  toast(`${operation === 'rename' ? 'Renamed' : 'Moved'} ${plan.source} → ${plan.destination}`);
}
async function copySelection() {
  const selected = codeEditor.getSelection();
  if (!selected) throw new Error('Select text before copying.');
  if (!navigator.clipboard?.writeText) throw new Error('Clipboard write access is unavailable in this browser context.');
  await navigator.clipboard.writeText(selected); toast('Selection copied.');
}
async function cutSelection() {
  const selected = codeEditor.getSelection();
  if (!selected) throw new Error('Select text before cutting.');
  if (!navigator.clipboard?.writeText) throw new Error('Clipboard write access is unavailable in this browser context.');
  await navigator.clipboard.writeText(selected); codeEditor.replaceSelection(''); codeEditor.focus();
}
async function pasteClipboard() {
  if (!navigator.clipboard?.readText) throw new Error('Clipboard read access is unavailable in this browser context.');
  const text = await navigator.clipboard.readText(); codeEditor.replaceSelection(text); codeEditor.focus();
}
function downloadActive() {
  if (!activePath) throw new Error('Open a file first.');
  const blob = new Blob([codeEditor.value], {type:'text/plain;charset=utf-8'}); const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href=url; anchor.download=activePath.split('/').at(-1); document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  updateOutput(`Downloaded ${activePath}.`);
}
async function shareProject() {
  if (!activeProject) throw new Error('Open a project first.');
  const files = await listFiles();
  if (!navigator.share || typeof File === 'undefined') { await exportProject('zip'); toast('Native sharing is unavailable; project ZIP download started.'); return; }
  const file = new File([makeStoredZip(files)], `${activeProject.name}.zip`, {type:'application/zip'});
  if (navigator.canShare && !navigator.canShare({files:[file]})) throw new Error('This browser cannot share project files. Use Export instead.');
  await navigator.share({title:`AXON Code: ${activeProject.name}`, files:[file]});
}
async function importFiles(fileList) {
  const list = [...fileList];
  if (!activeProject) await createProject(list[0]?.name.replace(/\.[^.]+$/, '') || 'Imported project');
  const incoming = []; const skipped = [];
  for (const file of list) {
    if (/\.zip$/i.test(file.name)) { incoming.push(...await unzip(await file.arrayBuffer())); continue; }
    if (file.size > MAX_FILE_BYTES) { skipped.push(`${file.name} (over 16 MB)`); continue; }
    incoming.push({path: file.webkitRelativePath || file.name, bytes: new Uint8Array(await file.arrayBuffer())});
  }
  const existing = new Set((await listFiles()).map((file) => file.path));
  const clashes = incoming.filter((item) => existing.has(item.path)).map((item) => item.path);
  // The starter README is not the owner's work, so an imported README replaces it silently.
  const starter = (await readFile(activeProject.id, 'README.md'))?.revision === 1;
  const asked = clashes.filter((path) => !(starter && path === 'README.md'));
  if (asked.length) {
    if (!confirm(`Replace ${asked.length} existing file(s)?\n${asked.slice(0, 8).join('\n')}`)) return;
    await reviewTools.createPoint('Before import');
  }
  let added = 0, binary = 0;
  for (const item of incoming) {
    const path = safePath(item.path);
    if (!path) { skipped.push(`${item.path} (unsafe name)`); continue; }
    const kind = classify(item.bytes);
    await writeFile(path, kind.content, undefined, kind.bytes);
    buffers.delete(path); openTabs = openTabs.filter((open) => open !== path); if (activePath === path) activePath = null;
    added += 1; if (kind.bytes) binary += 1;
  }
  if (!activePath) { setEditorValue(''); $('editor').disabled = true; }
  renderTabs(); await renderExplorer(); updateButtons();
  updateOutput(`Import complete: ${added} file(s) added, ${binary} of them not text (kept unchanged).${skipped.length ? `\nNOT imported:\n${skipped.join('\n')}` : ''}`);
  toast(`Imported ${added} file(s)`);
}
async function searchProject() {
  if (!activeProject) throw new Error('Open a project first.');
  const files = await listFiles();
  for (const file of files) { const buffer = buffers.get(file.path); if (buffer) file.content = buffer.content; }
  const hits = searchFiles(files, $('searchInput').value);
  const target = $('searchResults'); target.replaceChildren();
  if (!hits.length) { target.textContent = 'No matches.'; return; }
  for (const hit of hits) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'palette-command';
    button.textContent = `${hit.path}:${hit.line}  ${hit.text}`;
    button.addEventListener('click', () => void openFile(hit.path).then(() => codeEditor.gotoLine(hit.line)));
    target.append(button);
  }
}
function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
  return (crc ^ -1) >>> 0;
}
function makeStoredZip(files) {
  const enc = new TextEncoder(); const locals = []; const centrals = []; let offset = 0;
  const u16 = (view, at, value) => view.setUint16(at, value, true); const u32 = (view, at, value) => view.setUint32(at, value, true);
  for (const file of files) {
    const name = enc.encode(file.path); const data = fileBytes(file); const crc = crc32(data);
    const local = new Uint8Array(30 + name.length + data.length); const lv = new DataView(local.buffer);
    u32(lv,0,0x04034b50); u16(lv,4,20); u16(lv,6,0x0800); u16(lv,8,0); u32(lv,14,crc); u32(lv,18,data.length); u32(lv,22,data.length); u16(lv,26,name.length); u16(lv,28,0); local.set(name,30); local.set(data,30+name.length); locals.push(local);
    const central = new Uint8Array(46 + name.length); const cv = new DataView(central.buffer);
    u32(cv,0,0x02014b50); u16(cv,4,20); u16(cv,6,20); u16(cv,8,0x0800); u16(cv,10,0); u32(cv,16,crc); u32(cv,20,data.length); u32(cv,24,data.length); u16(cv,28,name.length); u16(cv,30,0); u16(cv,32,0); u32(cv,42,offset); central.set(name,46); centrals.push(central); offset += local.length;
    if (offset > 256 * 1024 * 1024) throw new Error('ZIP export exceeds 256 MiB.');
  }
  const centralLength = centrals.reduce((sum,item) => sum + item.length,0); const end = new Uint8Array(22); const ev = new DataView(end.buffer);
  u32(ev,0,0x06054b50); u16(ev,8,files.length); u16(ev,10,files.length); u32(ev,12,centralLength); u32(ev,16,offset);
  return new Blob([...locals,...centrals,end],{type:'application/zip'});
}
async function exportProject(format) {
  const files = await listFiles();
  if (!files.length) throw new Error('There are no files to export.');
  const sensitive = files.filter((file) => /(^|\/)(\.env(?:\.|$)|id_rsa|id_ed25519|credentials?\.|secrets?\.)/i.test(file.path));
  if (sensitive.length && !confirm(`Sensitive-looking files are included:\n${sensitive.map((file) => file.path).join('\n')}\nContinue with export?`)) return;
  let blob, filename;
  if (format === 'zip') { blob = makeStoredZip(files); filename = `${activeProject.name.replace(/[^a-z0-9_-]+/gi,'-')}.zip`; }
  else if (format === 'json') { blob = new Blob([JSON.stringify({schema:'axon-direct-export/v1',project:activeProject,files:files.map((file)=>file.bytes?{path:file.path,omitted:'not a text file; use ZIP export'}:{path:file.path,content:file.content})},null,2)],{type:'application/json'}); filename = `${activeProject.name}.json`; }
  else { const body = files.map((file) => `===== ${file.path} =====\n${file.bytes ? '[not a text file; use ZIP export]' : file.content}`).join('\n\n'); blob = new Blob([format === 'md' ? `# ${activeProject.name}\n\n${body}` : body],{type:format==='md'?'text/markdown':'text/plain'}); filename = `${activeProject.name}.${format}`; }
  const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href=url; anchor.download=filename; document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  updateOutput(`Exported ${files.length} file(s) as ${filename}. Review the exported contents before sharing.`); toast('Export started');
}
function installPreviewErrorBridge() {
  window.addEventListener('message', (event) => {
    if (event.source !== $('previewFrame').contentWindow || !event.data || event.data.__axonPreviewError !== true) return;
    $('problemsText').textContent = `${event.data.message || 'Preview error'}\n${event.data.source || ''}:${event.data.line || '?'}:${event.data.column || '?'}`;
    updateOutput(`Preview error: ${event.data.message || 'Unknown error'}`, true);
  });
}
async function previewProject() {
  const files = await listFiles(); const byPath = new Map(files.map((file) => [file.path, file.content]));
  let htmlPath = byPath.has('index.html') ? 'index.html' : files.find((file) => /\.html?$/i.test(file.path))?.path;
  if (!htmlPath) throw new Error('No HTML entry file was found. Web preview is not available for this project.');
  let html = byPath.get(htmlPath); const base = htmlPath.includes('/') ? htmlPath.slice(0, htmlPath.lastIndexOf('/') + 1) : '';
  const resolveAsset = (raw) => { if (/^(?:[a-z]+:|\/|#|data:)/i.test(raw)) return null; const joined = `${base}${raw.replace(/^\.\//,'')}`.split('/'); const output=[]; for (const part of joined) { if (part==='..') { if (!output.length) return null; output.pop(); } else if (part && part!=='.') output.push(part); } const path=safePath(output.join('/')); return path ? byPath.get(path) : null; };
  html = html.replace(/<link\b([^>]*?)href=["']([^"']+)["']([^>]*)>/gi, (whole, before, href, after) => {
    if (!/stylesheet/i.test(`${before} ${after}`)) return '<!-- external/non-style resource omitted by AXON preview -->';
    const css = resolveAsset(href); return css === null ? '<!-- blocked external or missing stylesheet -->' : `<style>\n${css.replace(/<\/style/gi,'<\\/style')}\n</style>`;
  });
  html = html.replace(/<script\b([^>]*?)src=["']([^"']+)["']([^>]*)><\/script>/gi, (_whole, before, src, after) => {
    const js = resolveAsset(src); return js === null ? '<!-- blocked external or missing script -->' : `<script>${js.replace(/<\/script/gi,'<\\/script')}<\/script>`;
  });
  html = html.replace(/(<img\b[^>]*?\bsrc=)(["'])([^"']+)\2/gi, (whole, before, quote, src) => {
    if (/^(?:[a-z]+:|\/|#)/i.test(src)) return whole;
    const path = safePath(`${base}${src.replace(/^\.\//, '')}`); const file = path && files.find((item) => item.path === path);
    const url = file && imageDataUrl(file); return url ? `${before}${quote}${url}${quote}` : whole;
  });
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">`;
  const bridge = `<script>addEventListener('error',function(e){parent.postMessage({__axonPreviewError:true,message:String(e.message||'Preview error'),source:String(e.filename||''),line:e.lineno||0,column:e.colno||0},'*')});addEventListener('unhandledrejection',function(e){parent.postMessage({__axonPreviewError:true,message:String(e.reason&&e.reason.message||e.reason||'Unhandled rejection')},'*')});<\/script>`;
  html = html.replace(/<head\b[^>]*>/i, (match) => `${match}${csp}${bridge}`);
  if (!/<head\b/i.test(html)) html = `<!doctype html><html><head>${csp}${bridge}</head><body>${html}</body></html>`;
  $('previewFrame').srcdoc = html; switchPanel('preview'); updateOutput(`Preview loaded from ${htmlPath}. Only local linked CSS/JS were inlined. Network access is blocked by the preview CSP.`);
}
function switchPanel(name) {
  for (const panel of ['output','problems','changes','preview','resources','terminal','capabilities','jobs']) {
    $(`${panel}Panel`).classList.toggle('hidden', panel !== name);
    document.querySelector(`[data-panel="${panel}"]`).classList.toggle('active', panel === name);
  }
}
async function loadCapabilities() {
  const target = $('capabilityList');
  target.replaceChildren();
  try {
    let registry = window.__AXON_CAPABILITY_REGISTRY__ ?? null;
    if (!registry) {
      const response = await fetch('../docs/CAPABILITY_REGISTRY.json', { cache: 'no-store' });
      if (!response.ok) throw new Error(`Registry request failed (${response.status}).`);
      registry = await response.json();
    }
    if (registry.schemaVersion !== 1 || !Array.isArray(registry.capabilities)) throw new Error('Registry schema is not recognised.');
    if (!registry.capabilities.length) throw new Error('No capability result records are available.');
    for (const item of registry.capabilities) {
      const row = document.createElement('div');
      row.className = 'capability-row';
      const name = document.createElement('strong');
      name.textContent = item.id;
      const status = document.createElement('span');
      status.textContent = item.status;
      status.className = `capability-status status-${String(item.status).toLowerCase().replace(/[^a-z]+/g, '-')}`;
      row.append(name, status);
      target.append(row);
    }
  } catch (error) {
    target.textContent = `NOT RUN — capability registry unavailable: ${error instanceof Error ? error.message : String(error)}`;
  }
}
function allCommands() {
  return [
    ['New project', () => $('newProjectButton').click()], ['Run tests', () => runBrowserJavaScript('test')], ['Check this file', () => $('checkButton').click()], ['Restore points and written code', () => document.querySelector('[data-panel="changes"]').click()], ['Search in all files', () => $('searchInput').focus()], ['Open / import files', () => $('openProjectButton').click()], ['Create file', () => $('newFileButton').click()],
    ['Save current file', () => saveActive()], ['Save all open files', () => saveAll()], ['Rename active file', () => relocateActive('rename')], ['Move active file', () => relocateActive('move')], ['Clear editor', () => codeEditor.clear()], ['Select all source text', () => codeEditor.selectAll()], ['Copy source text', () => copySelection()], ['Cut source text', () => cutSelection()], ['Paste clipboard', () => pasteClipboard()], ['Download active file', () => downloadActive()], ['Share project', () => shareProject()], ['Run JavaScript', () => runBrowserJavaScript()], ['Stop JavaScript run', () => stopBrowserRun()], ['Preview web project', () => previewProject()], ['Export project', () => $('exportButton').click()],
    ['Show output panel', () => switchPanel('output')], ['Show problems panel', () => switchPanel('problems')], ['Show preview panel', () => switchPanel('preview')],
    ['Show resources panel', () => switchPanel('resources')], ['Show terminal status', () => switchPanel('terminal')], ['Show capability registry', () => { switchPanel('capabilities'); return loadCapabilities(); }], ['Show browser jobs', () => { switchPanel('jobs'); return renderJobs(); }]
  ];
}
function showPalette() {
  const dialog = $('paletteDialog'); const input = $('paletteSearch'); const list = $('paletteCommands');
  const draw = () => { list.replaceChildren(); for (const [name, action] of allCommands().filter(([name]) => name.toLowerCase().includes(input.value.toLowerCase()))) { const button=document.createElement('button'); button.className='palette-command'; button.textContent=name; button.addEventListener('click',()=>{dialog.close();Promise.resolve(action()).catch((error)=>toast(error.message));}); list.append(button); } };
  input.value=''; input.oninput=draw; draw(); dialog.showModal(); input.focus();
}

async function stopBrowserRun(reason = 'Stopped by user.') {
  if (!activeRun) return;
  const run = activeRun;
  activeRun = null;
  clearTimeout(run.timer);
  try { run.worker.terminate(); } catch {}
  $('stopButton').disabled = true;
  $('runStatus').textContent = reason; // shown at once; the job record is updated afterwards
  if (browserJobs && run.jobId) { try { if (runDispatcher) await runDispatcher.cancel(run.jobId); else await browserJobs.cancel(run.jobId); await renderJobs(); } catch {} }
  $('stopButton').disabled = true;
  $('runButton').disabled = !activePath;
  $('runStatus').textContent = reason;
  updateOutput(`\n${reason}`, true);
}
async function runPythonFile() {
  if (pythonRun || activeRun) throw new Error('Stop the current run first.');
  $('runStatus').textContent = 'Preparing…';
  try { await saveAll(); } catch (error) { throw new Error(`Run cancelled: your files could not be saved first (${error?.message ?? error}).`); }
  const sources = await projectSources();
  const path = activePath;
  switchPanel('output'); updateOutput(`Run ${path}`);
  const run = startPython(sources.get(path), [...sources].map(([name, content]) => ({path: name, content})), (state) => { $('runStatus').textContent = state; }, $('stdinInput').value.split('\n').filter((line, i, all) => i < all.length - 1 || line !== ''));
  pythonRun = run; updateButtons(); $('stopButton').disabled = false;
  let result;
  try { result = await run.done; }
  catch (error) { result = {status: 'failed', stdout: '', stderr: '', message: error.message}; }
  finally { pythonRun = null; $('stopButton').disabled = true; updateButtons(); }
  const ok = result.status === 'completed';
  $('runStatus').textContent = ok || result.status === 'stopped' ? result.message : `Failed: ${result.message.split('\n').filter(Boolean).pop()}`;
  updateOutput([`Run ${path}`, result.stdout, result.stderr, result.message].filter(Boolean).join('\n'));
}

async function projectSources() {
  return new Map((await listFiles()).filter((file) => !file.bytes).map((file) => [file.path, file.content]));
}
function showProblems(problems) {
  const text = problems.map((p) => `${p.file ? `${p.file}:${p.line} ` : ''}${p.message}`).join('\n');
  $('problemsText').textContent = text; $('runStatus').textContent = 'Not run: fix the problem first.'; updateOutput(text); switchPanel('problems');
}
async function runBrowserJavaScript(mode = 'run') {
  if (!activeProject || (mode === 'run' && !activePath)) throw new Error('Open a code file first.');
  if (mode === 'run' && /\.py$/i.test(activePath)) return runPythonFile();
  if (mode === 'run' && !runner.isRunnableFile(activePath)) throw new Error('Run supports JavaScript and TypeScript files.');
  // Replace any earlier "Completed" status at once so it cannot be read as this run's result.
  $('runStatus').textContent = 'Preparing…';
  // CX7-S3: a runaway worker can crash the page on a small phone, so every unsaved file is written to the project store BEFORE the run starts.
  try { await saveAll(); } catch (error) { throw new Error(`Run cancelled: your files could not be saved first (${error?.message ?? error}).`); }
  const files = await projectSources();
  const entries = mode === 'test' ? [...files.keys()].filter(runner.isTestFile) : [activePath];
  let source = mode === 'run' ? files.get(activePath) : '';
  let linked = null;
  if (mode === 'test' || runner.needsLinking(activePath, source)) {
    linked = await runner.link(files, entries, mode);
    if (!linked.ok) { showProblems(linked.problems); return; }
    source = linked.script;
  }
  if (new TextEncoder().encode(source).byteLength > 1024 * 1024) throw new Error('Source exceeds the 1 MiB browser execution limit.');
  switchPanel('output');
  if (!browserWorkerProvider) {
    browserWorkerProvider = new BrowserOpaqueWorkerProvider(document);
    await browserWorkerProvider.initialize();
  }
  if (activeRun) await stopBrowserRun('Previous run terminated before starting a new run.');
  const runPath = mode === 'test' ? `tests (${entries.length} file${entries.length === 1 ? '' : 's'})` : activePath;
  const timeLimit = mode === 'test' ? 20000 : 5000;
  const captured = [];
  const startRun = async (job) => {
  let worker;
  try { worker = browserWorkerProvider.createWorker(); }
  catch (error) { if (job && !runDispatcher) await browserJobs.transition(job.id, 'failed', String(error)); throw error; }
  const started = performance.now();
  const run = { worker, jobId: job?.id ?? null, timer: 0, outputBytes: 0, settled: false };
  activeRun = run;
  $('runButton').disabled = true;
  $('stopButton').disabled = false;
  $('runStatus').textContent = 'Running in an opaque-origin worker…';
  void renderJobs();
  updateOutput(`Running ${runPath}…`);
  const finish = (message) => {
    if (run.settled) return;
    run.settled = true;
    clearTimeout(run.timer);
    if (activeRun === run) activeRun = null;
    worker.terminate();
    if (browserJobs && run.jobId) { const state = message.startsWith('Completed') ? 'completed' : 'failed'; void (runDispatcher ? runDispatcher.settle(run.jobId, state, message) : browserJobs.transition(run.jobId, state, message)).then(renderJobs).catch(() => {}); }
    $('stopButton').disabled = true;
    $('runButton').disabled = !activePath;
    $('runStatus').textContent = message;
    updateOutput(`${message}\nElapsed: ${(performance.now() - started).toFixed(1)} ms`, true);
  };
  worker.addEventListener('message', (event) => {
    const message = event.data;
    if (!message || typeof message.type !== 'string') return;
    if (message.type === 'stdout' || message.type === 'stderr') {
      const text = String(message.text ?? '');
      if (linked && message.type === 'stdout' && runner.isReportLine(text)) { captured.push(text); return; }
      const bytes = new TextEncoder().encode(text).byteLength;
      run.outputBytes += bytes;
      if (run.outputBytes > 256 * 1024) { finish('Output limit exceeded; worker terminated.'); return; }
      updateOutput(`${message.type === 'stderr' ? 'stderr: ' : ''}${text}`, true);
    } else if (message.type === 'completed') {
      if (mode !== 'test') return finish(`Completed (exit ${message.exitCode ?? 0}).`);
      const report = runner.readTestReport(captured.join('\n'), linked.nonce);
      if (!report) finish('Failed: the tests did not report a result, so nothing is proven.');
      else if (report.failed || !report.passed) finish(`Failed: ${report.failed} test(s) failed, ${report.passed} passed.`);
      else finish(`Completed: all ${report.passed} test(s) passed.`);
    }
    else if (message.type === 'failed') finish(`Failed${message.line && !linked ? ` at line ${message.line}` : ''}: ${message.text ?? 'Worker error'}`);
    else if (message.type === 'blocked') finish(`Blocked: ${message.text ?? 'Worker policy limit reached.'}`);
  });
  worker.addEventListener('error', (event) => finish(`Worker error: ${event.message ?? 'Unknown error'}`));
  run.timer = setTimeout(() => finish(`Time limit exceeded (${timeLimit / 1000} seconds); worker terminated.`), timeLimit);
  worker.postMessage({ type: 'axon-execute', source, sourceUrl: `axon-user://${encodeURIComponent(activePath ?? 'tests')}`, outputLimitBytes: 256 * 1024, stdin: $('stdinInput').value.split('\n').slice(0, 128) });
  };
  if (browserJobs && runDispatcher) {
    const job = await runDispatcher.submit({ owner: activeProject.id, origin: 'user', kind: 'javascript', start: startRun });
    if (job.state === 'queued') { $('runStatus').textContent = 'Queued: another job is running.'; updateOutput('Queued: another job is running. It will start by itself.'); void renderJobs(); }
  } else {
    const job = browserJobs ? await browserJobs.create({ owner: activeProject.id, origin: 'user', kind: 'javascript' }) : null;
    await startRun(job);
  }
}

async function runInSandbox(script, timeLimit = 20000) {
  if (!browserWorkerProvider) { browserWorkerProvider = new BrowserOpaqueWorkerProvider(document); await browserWorkerProvider.initialize(); }
  const worker = browserWorkerProvider.createWorker();
  return new Promise((resolve) => {
    const text = []; const report = []; let bytes = 0;
    const finish = (note) => { clearTimeout(timer); worker.terminate(); resolve({text: [...text, ...(note ? [note] : [])].join('\n'), report: note ? '' : report.join('\n')}); };
    const timer = setTimeout(() => finish('Time limit exceeded.'), timeLimit);
    worker.addEventListener('message', ({data}) => {
      if (data?.type === 'stdout' || data?.type === 'stderr') {
        const line = String(data.text ?? ''); bytes += line.length;
        if (bytes > 256 * 1024) return finish('Output limit exceeded.');
        (runner.isReportLine(line) ? report : text).push(line);
      } else if (data?.type === 'completed') finish();
      else if (data?.type === 'failed' || data?.type === 'blocked') finish(data.text || 'The code failed.');
    });
    worker.addEventListener('error', (event) => finish(event.message || 'Worker error.'));
    worker.postMessage({type: 'axon-execute', source: script, sourceUrl: 'axon-user://coder', outputLimitBytes: 256 * 1024, stdin: []});
  });
}

async function renderJobs() {
  if (!browserJobs) return;
  const target = $('jobsList');
  target.replaceChildren();
  for (const job of await browserJobs.list()) {
    const row = document.createElement('div');
    row.className = 'resource-row';
    const details = document.createElement('span');
    const elapsed = job.elapsedMs + (job.state === 'running' && job.startedAt ? Date.now() - job.startedAt : 0);
    details.textContent = `${job.kind} · ${job.state} · origin: ${job.origin} · ${(elapsed / 1000).toFixed(1)}s${job.reason ? ` · ${job.reason}` : ''}`;
    const pause = document.createElement('button'); pause.textContent = 'Pause'; pause.disabled = true; pause.title = browserJobs.pause().reason;
    const resume = document.createElement('button'); resume.textContent = 'Resume'; resume.disabled = true; resume.title = browserJobs.resume().reason;
    const cancel = document.createElement('button'); cancel.textContent = 'Cancel'; cancel.disabled = !['queued', 'running'].includes(job.state);
    cancel.addEventListener('click', async () => {
      if (activeRun?.jobId === job.id) await stopBrowserRun('Cancelled by user.');
      else { if (runDispatcher) await runDispatcher.cancel(job.id); else await browserJobs.cancel(job.id); await renderJobs(); }
    });
    row.append(details, pause, resume, cancel);
    target.append(row);
  }
  if (!target.childElementCount) target.textContent = 'No jobs yet.';
}

async function refreshResources() {
  const rows = [];
  const memory = performance.memory?.usedJSHeapSize;
  rows.push(`<div><strong>Browser memory</strong><span>${Number.isFinite(memory) ? `${(memory/1048576).toFixed(1)} MiB JS heap` : 'Not exposed'}</span></div>`);
  let storage = 'Not exposed';
  try { const estimate = await navigator.storage?.estimate?.(); if (estimate) storage = `${((estimate.usage||0)/1048576).toFixed(1)} / ${((estimate.quota||0)/1048576).toFixed(1)} MiB`; } catch {}
  rows.push(`<div><strong>Storage</strong><span>${storage}</span></div><div><strong>Host runtime</strong><span>Not connected</span></div><div><strong>Thermal / battery</strong><span>Unavailable in browser</span></div>`);
  $('resourceText').innerHTML = rows.join('');
}

$('editor').addEventListener('input', () => {
  if (!activePath) return;
  const buffer = buffers.get(activePath); if (!buffer) return;
  buffer.content = $('editor').value; buffer.dirty = buffer.content !== buffer.savedContent;
  $('editorStatus').textContent = buffer.dirty ? 'Unsaved changes' : 'Saved'; updateCursorStatus(); renderTabs(); void renderExplorer(); updateButtons();
});
$('editor').addEventListener('click', updateCursorStatus); $('editor').addEventListener('keyup', updateCursorStatus);
$('editor').addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void saveActive().catch((error)=>toast(error.message)); }
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'p') { event.preventDefault(); showPalette(); }
  if (event.key === 'Tab') { event.preventDefault(); codeEditor.replaceSelection('  '); }
});
document.querySelectorAll('[data-insert]').forEach((button) => button.addEventListener('click', () => {
  const value = button.dataset.insert.replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('\\n','\n');
  if ($('editor').disabled) return; codeEditor.replaceSelection(value); codeEditor.focus();
}));
$('newProjectButton').addEventListener('click', () => $('projectDialog').showModal());
$('createProjectConfirm').addEventListener('click', (event) => { event.preventDefault(); $('projectDialog').close(); void createProject($('projectNameInput').value).then(()=>toast('Project created')).catch((error)=>toast(error.message)); });
$('openProjectButton').addEventListener('click', async () => {
  const projects=await listProjects(); if (projects.length) { const choice=prompt(`Enter a project number to open, or leave blank to import files:\n${projects.map((project,index)=>`${index+1}. ${project.name}`).join('\n')}`); if (choice?.trim()) { const index=Number(choice)-1; if (projects[index]) return openProject(projects[index].id); } }
  $('fileInput').click();
});
$('importProjectInput').addEventListener('change', async (event) => {
  const files=[...event.target.files]; if (!files.length) return; const defaultName=files[0].webkitRelativePath?.split('/')[0] || files[0].name.replace(/\.[^.]+$/,'');
  await createProject(defaultName); await importFiles(files); event.target.value='';
});
$('fileInput').addEventListener('change', (event)=>void importFiles([...event.target.files]).catch((error)=>toast(error.message)).finally(()=>event.target.value=''));
$('importFilesButton').addEventListener('click', ()=>$('fileInput').click());
$('newFileButton').addEventListener('click', ()=>$('newFileDialog').showModal());
$('createFileConfirm').addEventListener('click',(event)=>{event.preventDefault();$('newFileDialog').close();void newFile($('newFilePath').value).catch((error)=>toast(error.message));});
$('saveButton').addEventListener('click',()=>void saveActive().catch((error)=>toast(error.message)));
$('saveAllButton').addEventListener('click',()=>void saveAll().catch((error)=>toast(error.message)));
$('renameButton').addEventListener('click',()=>void relocateActive('rename').catch((error)=>toast(error.message)));
$('moveButton').addEventListener('click',()=>void relocateActive('move').catch((error)=>toast(error.message)));
$('clearEditorButton').addEventListener('click',()=>{if(activePath && confirm('Clear the entire editor contents?')) codeEditor.clear();});
$('selectAllButton').addEventListener('click',()=>{codeEditor.selectAll();codeEditor.focus();});
$('copyButton').addEventListener('click',()=>void copySelection().catch(error=>toast(error.message)));
$('cutButton').addEventListener('click',()=>void cutSelection().catch(error=>toast(error.message)));
$('pasteButton').addEventListener('click',()=>void pasteClipboard().catch(error=>toast(error.message)));
$('downloadButton').addEventListener('click',()=>{try{downloadActive();}catch(error){toast(error.message);}});
$('shareButton').addEventListener('click',()=>void shareProject().catch(error=>toast(error.message)));
$('deleteButton').addEventListener('click',()=>void deleteActive().catch((error)=>toast(error.message)));
$('undoDeleteButton').addEventListener('click',()=>void undoDelete().catch((error)=>toast(error.message)));
$('refreshButton').addEventListener('click',()=>void renderExplorer());
$('testButton').addEventListener('click',()=>void runBrowserJavaScript('test').catch((error)=>{ $('runStatus').textContent = error.message; updateOutput(error.message); }));
$('searchButton').addEventListener('click',()=>void searchProject().catch((error)=>toast(error.message)));
$('searchInput').addEventListener('keydown',(event)=>{ if (event.key === 'Enter') void searchProject().catch((error)=>toast(error.message)); });
$('runButton').addEventListener('click',()=>void runBrowserJavaScript().catch((error)=>{ $('runStatus').textContent = error.message; updateOutput(error.message); }));
$('stopButton').addEventListener('click',()=>{ if (pythonRun) pythonRun.stop(); else void stopBrowserRun(); });
$('previewButton').addEventListener('click',()=>void previewProject().catch((error)=>{switchPanel('problems');$('problemsText').textContent=error.message;}));
$('exportButton').addEventListener('click',()=>$('exportDialog').showModal());
$('exportConfirm').addEventListener('click',(event)=>{event.preventDefault();$('exportDialog').close();void exportProject($('exportFormat').value).catch((error)=>toast(error.message));});
$('paletteButton').addEventListener('click',showPalette);
$('settingsButton').addEventListener('click',()=>$('infoDialog').showModal());
document.querySelectorAll('[data-panel]').forEach((button)=>button.addEventListener('click',()=>{switchPanel(button.dataset.panel);if(button.dataset.panel==='resources')void refreshResources();if(button.dataset.panel==='capabilities')void loadCapabilities();if(button.dataset.panel==='jobs')void renderJobs();}));
window.addEventListener('beforeunload',(event)=>{ if (activeRun) { try { activeRun.worker.terminate(); } catch {} }if ([...buffers.values()].some((buffer)=>buffer.dirty)) {event.preventDefault();event.returnValue='';}});
window.addEventListener('keydown',(event)=>{if ((event.ctrlKey||event.metaKey)&&event.shiftKey&&event.key.toLowerCase()==='p'){event.preventDefault();showPalette();}});

try {
  reviewTools = installReviewTools({
    db: () => db, project: () => activeProject, activePath: () => activePath, text: () => codeEditor.value,
    saveAll, listFiles, writeFile, toast, output: updateOutput, panel: switchPanel, sandbox: runInSandbox,
    gotoLine: (line) => codeEditor.gotoLine(line), setText: (text) => codeEditor.replaceAll(text),
    // Re-reads every open file after files were changed underneath the editor.
    async reload() {
      const wanted = activePath; buffers = new Map(); openTabs = []; activePath = null; setEditorValue(''); $('editor').disabled = true;
      const names = new Set((await listFiles()).filter((file) => !file.bytes).map((file) => file.path));
      if (wanted && names.has(wanted)) await openFile(wanted); else { renderTabs(); await renderExplorer(); updateButtons(); }
    }
  });
  db = await openDatabase(); browserJobs = new BrowserJobService(await openJobDatabase()); runDispatcher = new RunDispatcher(browserJobs); await browserJobs.interruptRunning(); installPreviewErrorBridge(); await refreshResources(); await loadCapabilities();
  const projects = await listProjects();
  if (projects.length) await openProject(projects[0].id);
  if (activeProject) {
    // After a restart, return to the file that was open.
    let last = null; try { last = localStorage.getItem(`axon-code-last:${activeProject.id}`); } catch {}
    const record = last && (await listFiles()).find((file) => file.path === last && !file.bytes);
    if (record) await openFile(last);
  }
  updateOutput(`AXON Code direct-user Workbench loaded.\n${projects.length} local project(s) found.\nThe browser workbench does not depend on AXON Brain. Native execution and terminal remain host-provider capabilities.`);
} catch (error) {
  updateOutput(`Workbench initialisation failed: ${error instanceof Error ? error.message : String(error)}`);
  toast('Local workspace could not initialise.');
}

// Runs one Python file in a fresh locked-down frame (opaque origin, no network, its own worker).
import {buildPythonFrameHtml, PythonFrameParent} from '../dist/runtime/pythonFrame.js';
const NAMES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (bytes) => hex(await crypto.subtle.digest('SHA-256', bytes));
let pack;

async function loadPack() {
  if (pack) return pack;
  const report = await fetch('./size-report.json').then((r) => r.ok ? r.json() : null).catch(() => null);
  const base = report ? './' : '../node_modules/pyodide/';
  const assets = new Map(); const manifest = [];
  for (const name of NAMES) {
    const response = await fetch(base + name).catch(() => null);
    if (!response?.ok) throw new Error('Python is not installed here.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    const listed = report?.assets.find((asset) => asset.file === name);
    if (report && !listed) throw new Error(`Python file ${name} is not listed in the build report; refused.`);
    assets.set(name, bytes); manifest.push({name, bytes: listed?.bytes ?? bytes.length, sha256: listed?.sha256 ?? await sha256(bytes)});
  }
  return pack = {assets, manifest};
}

/** Returns {done, stop}. `done` always settles, also after stop(). */
export function startPython(source, files, onState, stdin = []) {
  let stopped; let parent; let frame;
  const stopSignal = new Promise((resolve) => { stopped = () => resolve({status: 'stopped', stdout: '', stderr: '', message: 'Stopped by user.'}); });
  const close = () => { frame?.remove(); frame = null; };
  const work = (async () => {
    onState('Loading Python…');
    const {assets, manifest} = await loadPack();
    const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
    frame = document.createElement('iframe'); frame.setAttribute('sandbox', 'allow-scripts'); frame.hidden = true; frame.id = 'pythonFrame';
    let handler = () => {}; let ready; const isReady = new Promise((resolve) => { ready = resolve; });
    const listen = (event) => { if (event.source !== frame?.contentWindow) return; if (event.data?.type === 'frame-ready' && event.data.nonce === nonce) ready(); else handler(event.data); };
    addEventListener('message', listen);
    frame.srcdoc = buildPythonFrameHtml(nonce); document.body.append(frame);
    try {
      await isReady;
      parent = new PythonFrameParent({nonce, manifest, sha256, transport: {post: (message, transfer) => frame?.contentWindow.postMessage(message, '*', transfer ?? []), onMessage: (next) => { handler = next; }, terminate: close}});
      await parent.load(assets);
      onState('Running Python…');
      return await parent.run(source, {files, stdin, timeoutMs: 10000});
    } finally { removeEventListener('message', listen); close(); }
  })();
  return {done: Promise.race([work, stopSignal]), stop: () => { stopped(); close(); }};
}

// CX7-S1 / ACX-02: Python (Pyodide) in a sandboxed browser frame.
// STATUS: source and Node protocol tests only. The frame itself has NEVER run in Chromium (registry row stays NOT RUN until the cloud run).
// Design: opaque-origin iframe (sandbox="allow-scripts", no allow-same-origin), CSP allows only blob: connections, so the runtime files are handed in
// by the parent as hash-checked ArrayBuffers and the frame can never reach the network. Stop = remove the frame.
export const PYTHON_FRAME_SANDBOX = 'allow-scripts';
export const PYTHON_FRAME_CSP = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src blob:; img-src 'none'; media-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; font-src 'none'; style-src 'none'";
export interface PyAssetManifestEntry { name: string; sha256: string; bytes: number }
export interface PyTransport { post(message: unknown, transfer?: ArrayBuffer[]): void; onMessage(handler: (message: unknown) => void): void; terminate(): void }
export interface PyRunOptions { files?: Array<{ path: string; content: string }>; stdin?: string[]; timeoutMs?: number; outputCapBytes?: number }
export interface PyRunResult { status: 'completed' | 'failed' | 'timeout' | 'output-limit' | 'stopped'; stdout: string; stderr: string; exitCode: number | null; message: string }
const REQUIRED = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];

/** Runs inside a Worker, so an endless Python loop never blocks the page and Stop (removing the frame) still works. Serialised with toString(). */
function pythonWorker(): void {
  const scope = self as any;
  const post = (message: unknown) => scope.postMessage(message);
  const urls = new Map<string, string>();
  let py: any = null; let out = ''; let err = ''; let cap = 262144; let bytes = 0; let blocked = false;
  const add = (kind: string, text: string) => { if (blocked) return; bytes += text.length; if (bytes > cap) { blocked = true; post({ type: 'output-limit' }); return; } if (kind === 'out') out += text; else err += text; };
  const realFetch = scope.fetch.bind(scope);
  scope.fetch = (input: any, init: any) => { const raw = typeof input === 'string' ? input : String(input?.url || input); const name = raw.split('/').pop()!.split('?')[0]!; if (urls.has(name)) return realFetch(urls.get(name), init); return Promise.reject(new TypeError('Network is not available.')); };
  // addEventListener, not onmessage: loading Pyodide can replace onmessage and the next command would be lost.
  scope.addEventListener('message', async (event: any) => {
    const d = event.data;
    try {
      if (d.command === 'assets') {
        for (const a of d.assets) urls.set(a.name, URL.createObjectURL(new Blob([a.buffer], { type: a.name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' })));
        const load = (name: string) => import(urls.get(name)!);
        const main = await load('pyodide.mjs'); const wasm = await load('pyodide.asm.mjs');
        py = await main.loadPyodide({ indexURL: 'axon-asset:/', createPyodideModule: wasm.default });
        py.setStdout({ batched: (t: string) => add('out', t + '\n') }); py.setStderr({ batched: (t: string) => add('err', t + '\n') });
        post({ type: 'ready' });
      } else if (d.command === 'run') {
        if (!py) { post({ type: 'failed', text: 'Python is not loaded.' }); return; }
        out = ''; err = ''; bytes = 0; blocked = false; cap = d.outputCapBytes > 0 ? d.outputCapBytes : 262144;
        const lines = Array.isArray(d.stdin) ? d.stdin.slice(0, 128).map(String) : [];
        py.setStdin({ stdin: () => (lines.length ? lines.shift() : undefined) });
        // The project's own files, so one Python file can import another.
        for (const file of d.files ?? []) { const target = '/home/pyodide/' + file.path; py.FS.mkdirTree(target.slice(0, target.lastIndexOf('/'))); py.FS.writeFile(target, file.content); }
        try { await py.runPythonAsync(String(d.source)); if (!blocked) post({ type: 'completed', stdout: out, stderr: err }); }
        catch (e: any) { if (!blocked) post({ type: 'failed', text: String(e?.message || e).slice(-4000), stdout: out, stderr: err }); }
      }
    } catch (e: any) { post({ type: 'failed', text: String(e?.message || e).slice(0, 4000) }); }
  });
}

export function buildPythonFrameHtml(nonce: string): string {
  if (!/^[A-Za-z0-9]{16,64}$/.test(nonce)) throw new Error('Frame nonce must be 16 to 64 letters or digits.');
  const worker = JSON.stringify(`(${pythonWorker.toString()})()`).replace(/</g, '\\u003c');
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${PYTHON_FRAME_CSP}"><script>(()=>{'use strict';
const NONCE=${JSON.stringify(nonce)};const post=(m)=>parent.postMessage({__axonPy:true,nonce:NONCE,...m},'*');
const worker=new Worker(URL.createObjectURL(new Blob([${worker}],{type:'text/javascript'})));
worker.onmessage=(event)=>post(event.data);
worker.onerror=(event)=>post({type:'failed',text:String(event.message||'Python worker failed.')+' @'+event.lineno+':'+event.colno});
addEventListener('message',(event)=>{const d=event.data;if(event.source!==parent||!d||d.__axonPyCommand!==true||d.nonce!==NONCE)return;worker.postMessage(d,d.command==='assets'?d.assets.map((a)=>a.buffer):[]);});
post({type:'frame-ready',origin:location.origin});})();<\/script>`;
}

export class PythonFrameParent {
  #transport: PyTransport; #sha256: (bytes: Uint8Array) => Promise<string>; #manifest: readonly PyAssetManifestEntry[]; #nonce: string;
  #ready = false; #listener: ((m: Record<string, unknown>) => void) | null = null; ignoredMessages = 0;
  constructor(options: { transport: PyTransport; sha256: (bytes: Uint8Array) => Promise<string>; manifest: readonly PyAssetManifestEntry[]; nonce: string }) {
    this.#transport = options.transport; this.#sha256 = options.sha256; this.#manifest = options.manifest; this.#nonce = options.nonce;
    options.transport.onMessage((raw) => {
      const m = raw as Record<string, unknown> | null;
      if (!m || typeof m !== 'object' || m['__axonPy'] !== true || m['nonce'] !== this.#nonce) { this.ignoredMessages += 1; return; }
      this.#listener?.(m);
    });
  }
  get ready(): boolean { return this.#ready; }
  /** Every required file must be listed, present, the exact size, and match its SHA-256; extra files are refused. */
  async verifyAssets(assets: ReadonlyMap<string, Uint8Array>): Promise<void> {
    for (const name of REQUIRED) if (!this.#manifest.some((e) => e.name === name)) throw new Error(`Manifest is missing required file ${name}.`);
    const listed = new Set(this.#manifest.map((e) => e.name));
    if (listed.size !== this.#manifest.length) throw new Error('Manifest lists a file twice.');
    for (const name of assets.keys()) if (!listed.has(name)) throw new Error(`Unexpected file ${name}; refused.`);
    for (const entry of this.#manifest) {
      const bytes = assets.get(entry.name); if (!bytes) throw new Error(`Runtime file ${entry.name} is missing.`);
      if (bytes.byteLength !== entry.bytes) throw new Error(`Runtime file ${entry.name} has the wrong size.`);
      if ((await this.#sha256(bytes)) !== entry.sha256) throw new Error(`Runtime file ${entry.name} does not match its checksum; refused.`);
    }
  }
  async load(assets: ReadonlyMap<string, Uint8Array>, timeoutMs = 60000): Promise<void> {
    await this.verifyAssets(assets);
    const copies = this.#manifest.map((e) => { const src = assets.get(e.name) as Uint8Array; const buf = src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength) as ArrayBuffer; return { name: e.name, buffer: buf }; });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { this.#listener = null; this.#transport.terminate(); reject(new Error('Python did not finish loading in time.')); }, timeoutMs);
      this.#listener = (m) => { if (m['type'] === 'ready') { clearTimeout(timer); this.#listener = null; this.#ready = true; resolve(); } else if (m['type'] === 'failed') { clearTimeout(timer); this.#listener = null; reject(new Error(String(m['text'] ?? 'Python failed to load.'))); } };
      this.#transport.post({ __axonPyCommand: true, nonce: this.#nonce, command: 'assets', assets: copies }, copies.map((c) => c.buffer));
    });
  }
  run(source: string, options: PyRunOptions = {}): Promise<PyRunResult> {
    if (!this.#ready) return Promise.reject(new Error('Python is not loaded.'));
    if (this.#listener) return Promise.reject(new Error('A Python run is already in progress.'));
    if (typeof source !== 'string' || source.length > 1024 * 1024) return Promise.reject(new Error('Source must be text of at most 1 MiB.'));
    const timeoutMs = Math.min(30000, Math.max(500, Math.trunc(options.timeoutMs ?? 5000))); const cap = Math.min(1024 * 1024, Math.max(1024, Math.trunc(options.outputCapBytes ?? 262144)));
    return new Promise((resolve) => {
      const finish = (r: PyRunResult): void => { clearTimeout(timer); this.#listener = null; resolve(r); };
      const timer = setTimeout(() => { this.#ready = false; this.#transport.terminate(); finish({ status: 'timeout', stdout: '', stderr: '', exitCode: null, message: `Time limit exceeded (${timeoutMs / 1000} s); the Python frame was removed and must be loaded again.` }); }, timeoutMs);
      this.#listener = (m) => {
        const stdout = String(m['stdout'] ?? '').slice(0, cap); const stderr = String(m['stderr'] ?? '').slice(0, cap);
        if (m['type'] === 'completed') finish({ status: 'completed', stdout, stderr, exitCode: 0, message: 'Completed (exit 0).' });
        else if (m['type'] === 'failed') finish({ status: 'failed', stdout, stderr, exitCode: 1, message: String(m['text'] ?? 'Python failed.').slice(0, 4000) });
        else if (m['type'] === 'output-limit') { this.#ready = false; this.#transport.terminate(); finish({ status: 'output-limit', stdout: '', stderr: '', exitCode: null, message: 'Output limit exceeded; the Python frame was removed.' }); }
      };
      this.#transport.post({ __axonPyCommand: true, nonce: this.#nonce, command: 'run', source, files: options.files ?? [], stdin: (options.stdin ?? []).slice(0, 128), outputCapBytes: cap });
    });
  }
  stop(): void { this.#ready = false; const l = this.#listener; this.#listener = null; this.#transport.terminate(); void l; }
}

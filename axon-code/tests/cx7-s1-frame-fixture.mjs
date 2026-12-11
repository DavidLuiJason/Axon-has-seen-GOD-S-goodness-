// Emits JSON for the Chromium acceptance: frame html, manifest and base64 assets from node_modules/pyodide. NOT RUN in the authoring environment (no vendored pyodide).
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { buildPythonFrameHtml } from '../dist/runtime/pythonFrame.js';
const dir = path.dirname(createRequire(import.meta.url).resolve('pyodide/package.json'));
const names = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
const assets = {}; const manifest = [];
for (const name of names) { const b = readFileSync(path.join(dir, name)); assets[name] = b.toString('base64'); manifest.push({ name, bytes: b.length, sha256: createHash('sha256').update(b).digest('hex') }); }
const nonce = 'AcceptNonce1234567';
process.stdout.write(JSON.stringify({ html: buildPythonFrameHtml(nonce), nonce, manifest, assets }));

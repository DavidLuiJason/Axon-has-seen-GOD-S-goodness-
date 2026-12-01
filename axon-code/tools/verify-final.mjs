#!/usr/bin/env node
// npm run verify:final  -> runs the Director verification, then prints ONE verdict. Exit 0 only for PASS_PHONE.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decideVerdict, summarise } from './verify-final-lib.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reuse = process.argv.includes('--reuse-summary');
if (!reuse) spawnSync(process.execPath, ['tools/verify-director.mjs'], { cwd: root, stdio: 'inherit' });
const read = (rel) => { try { return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')); } catch { return null; } };
const result = decideVerdict(read('VERIFY_SUMMARY.json'), read('docs/CAPABILITY_REGISTRY.json'));
fs.writeFileSync(path.join(root, 'VERIFY_FINAL.json'), `${JSON.stringify({ schemaVersion: 1, ...result, at: new Date().toISOString() }, null, 2)}\n`);
process.stdout.write(`${summarise(result)}\n`);
process.exitCode = result.verdict === 'PASS_PHONE' ? 0 : result.verdict === 'FAIL' ? 1 : 2;

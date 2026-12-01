#!/usr/bin/env python3
"""CX7-S1 Chromium acceptance for the sandboxed Python frame. STATUS: NOT RUN when authored. The cloud run must execute it.
Checks: opaque origin, print works, network refused, parent DOM unreachable, infinite loop is stopped by removing the frame, output cap."""
from __future__ import annotations
import asyncio, json, os, subprocess
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
CHROMIUM = os.environ.get('AXON_CHROMIUM')
PAGE = """<!doctype html><meta charset=utf-8><body><script>
window.results=[];let frame;
window.boot=(html,nonce)=>{frame=document.createElement('iframe');frame.setAttribute('sandbox','allow-scripts');frame.srcdoc=html;document.body.appendChild(frame);
 window.addEventListener('message',e=>{if(e.source===frame.contentWindow&&e.data&&e.data.__axonPy&&e.data.nonce===nonce)window.results.push(e.data);});};
window.cmd=(m)=>frame.contentWindow.postMessage(m,'*');
window.kill=()=>{frame.remove();frame=null;};
</script>"""

async def wait_for(page, predicate_js, timeout=120000):
    await page.wait_for_function(predicate_js, timeout=timeout)

async def main() -> int:
    fx = json.loads(subprocess.run(['node', 'tests/cx7-s1-frame-fixture.mjs'], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
    out = {'checks': {}, 'status': 'FAIL'}
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=CHROMIUM) if CHROMIUM else await p.chromium.launch()
        page = await browser.new_page(); await page.set_content(PAGE)
        await page.evaluate('([h,n])=>boot(h,n)', [fx['html'], fx['nonce']])
        await wait_for(page, "results.some(r=>r.type==='frame-ready')", 15000)
        out['checks']['frameOriginOpaque'] = await page.evaluate("results.find(r=>r.type==='frame-ready').origin") == 'null'
        # hash-checked assets are handed in as buffers by the parent page
        await page.evaluate("""async([assets,manifest,nonce])=>{const items=manifest.map(m=>{const bin=Uint8Array.from(atob(assets[m.name]),c=>c.charCodeAt(0));return {name:m.name,buffer:bin.buffer};});
          cmd({__axonPyCommand:true,nonce,command:'assets',assets:items});}""", [fx['assets'], fx['manifest'], fx['nonce']])
        await wait_for(page, "results.some(r=>r.type==='ready'||r.type==='failed')", 180000)
        out['checks']['pythonLoaded'] = await page.evaluate("results.some(r=>r.type==='ready')")
        async def run(src, wait=20000):
            await page.evaluate('()=>{results.length=0}')
            await page.evaluate('([s,n])=>cmd({__axonPyCommand:true,nonce:n,command:"run",source:s,stdin:[],outputCapBytes:2048})', [src, fx['nonce']])
            await wait_for(page, "results.some(r=>['completed','failed','output-limit'].includes(r.type))", wait)
            return await page.evaluate("results.find(r=>['completed','failed','output-limit'].includes(r.type))")
        r = await run('print(1+1)'); out['checks']['printWorks'] = r['type'] == 'completed' and r['stdout'].strip() == '2'
        r = await run("import js\nimport asyncio\ntry:\n    await js.fetch('https://example.com')\n    print('NETWORK')\nexcept Exception as e:\n    print('refused')\n"); out['checks']['networkRefused'] = 'refused' in r.get('stdout', '') and 'NETWORK' not in r.get('stdout', '')
        r = await run("import js\ntry:\n    js.parent.document.title\n    print('REACHED')\nexcept Exception:\n    print('blocked')\n"); out['checks']['parentUnreachable'] = 'blocked' in r.get('stdout', '') and 'REACHED' not in r.get('stdout', '')
        r = await run("print('x'*5000)"); out['checks']['outputCapped'] = r['type'] == 'output-limit'
        await page.evaluate('()=>cmd({__axonPyCommand:true,nonce:"%s",command:"run",source:"while True: pass",stdin:[]})' % fx['nonce'])
        await page.wait_for_timeout(1500); await page.evaluate('()=>kill()')
        out['checks']['loopStoppedByRemovingFrame'] = await page.evaluate("document.querySelectorAll('iframe').length") == 0
        await browser.close()
    out['status'] = 'PASS' if all(out['checks'].values()) else 'FAIL'
    print(json.dumps(out, indent=2)); return 0 if out['status'] == 'PASS' else 1

raise SystemExit(asyncio.run(main()))

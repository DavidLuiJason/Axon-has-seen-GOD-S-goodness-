#!/usr/bin/env python3
"""D56 real Chromium proof on the BUILT page: zip in, multi-file run, tests pass and fail, search, zip out byte for byte."""
import io, pathlib, subprocess, sys, time, zipfile, os
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
PNG = bytes.fromhex('89504e470d0a1a0a0000000d4948445200000001000000010806000000' '1f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082')
FILES = {
    'main.ts': b"import { sum } from './lib/sum';\nconst n: number = sum(2, 3);\nconsole.log('SUM', n);\n",
    'lib/sum.ts': b"export const sum = (a: number, b: number): number => a - b;\n",
    'sum.test.js': b"import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { sum } from './lib/sum';\ntest('adds', () => assert.equal(sum(2, 3), 5));\n",
    'index.html': b"<html><head></head><body><img src=\"dot.png\"></body></html>\r\n",
    'dot.png': PNG,
}
buf = io.BytesIO()
with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
    for name, data in FILES.items(): z.writestr(name, data)
server = subprocess.Popen([sys.executable, '-m', 'http.server', '8791', '--directory', str(ROOT / 'build/ui')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    time.sleep(0.6)
    with sync_playwright() as p:
        browser = p.chromium.launch(); page = browser.new_context(accept_downloads=True).new_page()
        errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('http://127.0.0.1:8791/index.html'); page.wait_for_selector('.cm-content')
        page.locator('#fileInput').set_input_files(files=[{'name': 'demo.zip', 'mimeType': 'application/zip', 'buffer': buf.getvalue()}])
        page.wait_for_function("document.querySelector('#outputText').textContent.startsWith('Import complete')")
        print('PASS zip opened')
        def status(): 
            page.wait_for_function("/^(Completed|Failed|Blocked|Not run|Time|Output|Worker)/.test(document.querySelector('#runStatus').textContent)", timeout=30000)
            return page.locator('#runStatus').inner_text()
        page.locator('#fileTree').get_by_text('main.ts').click(); page.locator('#runButton').click()
        assert status().startswith('Completed'), status()
        assert 'SUM -1' in page.locator('#outputText').inner_text(); print('PASS TypeScript project with imports ran')
        page.locator('#testButton').click(); assert '1 test(s) failed' in status(), status(); print('PASS known-bad test fails')
        page.locator('#searchInput').fill('a - b'); page.locator('#searchButton').click()
        page.locator('#searchResults button').first.click()
        page.wait_for_function("document.querySelector('.cm-content').textContent.includes('a - b')"); print('PASS search opened the line')
        page.locator('.cm-content').click(); page.keyboard.press('Control+A')
        page.keyboard.insert_text("export const sum = (a: number, b: number): number => a + b;")
        page.locator('#testButton').click(); assert 'all 1 test(s) passed' in status(), status(); print('PASS fixed code passes')
        assert '__AXON_TEST_REPORT__' not in page.locator('#outputText').inner_text()
        page.locator('#previewButton').click()
        page.wait_for_function("document.querySelector('#previewFrame').srcdoc.includes('data:image/png;base64,')"); print('PASS preview keeps the picture')
        page.reload(); page.wait_for_selector('.cm-content')
        page.once('dialog', lambda d: d.accept('1')); page.locator('#openProjectButton').click()
        page.locator('#fileTree').get_by_text('dot.png').wait_for(); print('PASS project survives reload')
        page.locator('#exportButton').click()
        with page.expect_download() as info: page.locator('#exportConfirm').click()
        out = zipfile.ZipFile(info.value.path())
        for name in ['main.ts', 'sum.test.js', 'index.html', 'dot.png']:
            assert out.read(name) == FILES[name], f'{name} changed'
        print('PASS unedited files exported byte for byte')
        assert not errors, errors
        browser.close()
finally:
    server.terminate()

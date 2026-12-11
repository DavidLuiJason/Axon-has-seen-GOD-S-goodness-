#!/usr/bin/env python3
"""D56 part 3 real Chromium proof on the BUILT page: Run on a .py file, imports, errors, Stop, time limit."""
import pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parents[1]
server = subprocess.Popen([sys.executable, '-m', 'http.server', '8793', '--directory', str(ROOT / 'build/ui')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    time.sleep(0.6)
    with sync_playwright() as p:
        browser = p.chromium.launch(); page = browser.new_page()
        errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('http://127.0.0.1:8793/index.html'); page.wait_for_selector('.cm-content')
        def upload(name, text):
            page.locator('#fileInput').set_input_files(files=[{'name': name, 'mimeType': 'text/plain', 'buffer': text.encode()}])
            page.locator('#fileTree').get_by_text(name, exact=True).wait_for()
        def run(name):
            page.locator('#fileTree').get_by_text(name, exact=True).click(); page.locator('#runButton').click()
            page.wait_for_function("/^(Completed|Failed|Stopped|Time|Output)/.test(document.querySelector('#runStatus').textContent)", timeout=90000)
            return page.locator('#runStatus').inner_text(), page.locator('#outputText').inner_text()
        upload('helper.py', 'def double(n):\n    return n * 2\n')
        upload('main.py', 'from helper import double\nprint("VALUE", double(21))\n')
        upload('bad.py', 'x = 1\nraise ValueError("boom")\n'); upload('loop.py', 'while True:\n    pass\n')
        status, out = run('main.py'); assert status.startswith('Completed') and 'VALUE 42' in out, (status, out); print('PASS Python ran and imported a project file')
        status, out = run('bad.py'); assert status.startswith('Failed') and 'boom' in out and 'line 2' in out, (status, out); print('PASS Python error shown with its line')
        page.locator('#fileTree').get_by_text('loop.py', exact=True).click(); page.locator('#runButton').click()
        page.wait_for_function("document.querySelector('#runStatus').textContent.startsWith('Running Python')", timeout=90000)
        page.locator('#stopButton').click()
        page.wait_for_function("document.querySelector('#runStatus').textContent.startsWith('Stopped')", timeout=5000); assert page.locator('#pythonFrame').count() == 0; print('PASS Stop ends an endless loop')
        status, out = run('loop.py'); assert status.startswith('Failed: Time limit'), status; print('PASS time limit ends an endless loop')
        status, out = run('main.py'); assert 'VALUE 42' in out; print('PASS Python works again afterwards')
        assert not errors, errors
        browser.close()
finally:
    server.terminate()

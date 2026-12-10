#!/usr/bin/env python3
"""D56 part 2 real Chromium proof on the BUILT page: check, restore points, compare, write code, accept and reject."""
import pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parents[1]
server = subprocess.Popen([sys.executable, '-m', 'http.server', '8792', '--directory', str(ROOT / 'build/ui')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    time.sleep(0.6)
    with sync_playwright() as p:
        browser = p.chromium.launch(); page = browser.new_page()
        errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('http://127.0.0.1:8792/index.html'); page.wait_for_selector('.cm-content')
        def upload(name, text): page.locator('#fileInput').set_input_files(files=[{'name': name, 'mimeType': 'text/plain', 'buffer': text.encode()}])
        def source(path): 
            page.locator('#fileTree').get_by_text(path, exact=False).first.click(); page.wait_for_timeout(150)
            return page.locator('.cm-content').inner_text()
        def tab(name): page.locator(f'[data-panel="{name}"]').click()
        upload('app.js', 'const total = 1;\n'); page.locator('#fileTree').get_by_text('app.js').wait_for()
        upload('bad.json', '{"a":1,}'); page.locator('#fileTree').get_by_text('bad.json').wait_for()
        source('bad.json'); page.locator('#checkButton').click()
        assert 'finding' in page.locator('#problemsText').inner_text(); print('PASS checker reports broken JSON')
        source('app.js'); tab('changes'); page.locator('#pointName').fill('good'); page.locator('#pointButton').click()
        page.locator('#pointsList').get_by_text('good').wait_for(); print('PASS restore point saved')
        page.locator('.cm-content').click(); page.keyboard.press('Control+A'); page.keyboard.insert_text('const total = 2;')
        page.locator('#pointsList').get_by_text('Compare').click()
        page.wait_for_function("document.querySelector('#changesList').textContent.includes('+ const total = 2;')"); print('PASS compare shows the change')
        page.once('dialog', lambda d: d.accept()); page.get_by_role('button', name='Return to this').first.click()
        page.wait_for_function("document.querySelector('#changesList').textContent.startsWith('Returned')")
        assert 'total = 1' in source('app.js'); assert 'Before returning' in page.locator('#pointsList').inner_text(); print('PASS returned, and the newer state was kept')
        def write():
            page.locator('#writeCodeButton').click()
            page.wait_for_selector('#reviewVerdict', timeout=30000)
            return page.locator('#reviewVerdict').inner_text()
        page.locator('#templateSelect').select_option('date-format')
        assert 'all passed' in write(), page.locator('#changesList').inner_text(); assert 'dateFormat.mjs' not in page.locator('#fileTree').inner_text()
        page.locator('#rejectButton').click(); assert 'dateFormat.mjs' not in page.locator('#fileTree').inner_text(); print('PASS tested code shown, reject leaves files alone')
        write(); page.locator('#acceptButton').click()
        page.locator('#fileTree').get_by_text('dateFormat.mjs', exact=True).wait_for(); print('PASS accept writes the files')
        page.locator('#testButton').click()
        page.wait_for_function("/^(Completed|Failed)/.test(document.querySelector('#runStatus').textContent)", timeout=30000)
        assert page.locator('#runStatus').inner_text().startswith('Completed'), page.locator('#outputText').inner_text(); print('PASS accepted code passes Run tests')
        tab('changes'); page.locator('#templateSelect').select_option('regex-from-examples')
        page.locator('[data-param="matches"]').fill('abc'); page.locator('[data-param="nonMatches"]').fill('abc')
        assert 'Nothing was changed' in write(); assert not page.locator('#acceptButton').is_visible(); print('PASS impossible request offers nothing to accept')
        assert not errors, errors
        browser.close()
finally:
    server.terminate()

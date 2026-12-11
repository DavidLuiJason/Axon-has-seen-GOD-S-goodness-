#!/usr/bin/env python3
"""D56 part 4b real Chromium proof: typed input for JavaScript and Python, Format, Replace all with a restore point."""
import pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parents[1]
server = subprocess.Popen([sys.executable, '-m', 'http.server', '8795', '--directory', str(ROOT / 'build/ui')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    time.sleep(0.6)
    with sync_playwright() as p:
        browser = p.chromium.launch(); page = browser.new_page()
        errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('http://127.0.0.1:8795/index.html'); page.wait_for_selector('.cm-content')
        def upload(name, text):
            page.locator('#fileInput').set_input_files(files=[{'name': name, 'mimeType': 'text/plain', 'buffer': text.encode()}])
            page.locator('#fileTree').get_by_text(name, exact=True).wait_for()
        def open_file(name): page.locator('#fileTree').get_by_text(name, exact=True).click(); page.wait_for_timeout(200)
        def run():
            page.locator('#runButton').click()
            page.wait_for_function("/^(Completed|Failed)/.test(document.querySelector('#runStatus').textContent)", timeout=90000)
            return page.locator('#outputText').inner_text()
        upload('ask.py', 'name = input()\nprint("HELLO", name)\n'); upload('ask.js', 'const n = await readline();\nconsole.log("HI", n);\n')
        upload('messy.js', 'function  f( a,b ){\nreturn a+b\n}\n'); upload('data.json', '{"a":1,"b":[1,2]}'); upload('words.txt', 'cat dog cat\n')
        page.locator('#stdinInput').fill('Ada\n')
        open_file('ask.py'); assert 'HELLO Ada' in run(); print('PASS Python input() reads the input box')
        open_file('ask.js'); assert 'HI Ada' in run(); print('PASS JavaScript readline reads the input box')
        open_file('messy.js'); page.locator('#formatButton').click()
        page.wait_for_function("document.querySelector('.cm-content').innerText.includes('function f(a, b) {')"); print('PASS Format tidies JavaScript')
        open_file('data.json'); page.locator('#formatButton').click()
        page.wait_for_function("document.querySelector('.cm-content').innerText.includes('\"a\": 1')"); print('PASS Format tidies JSON')
        open_file('words.txt'); page.locator('#formatButton').click()
        page.wait_for_function("document.querySelector('#toast').textContent.includes('Formatting is available')"); print('PASS Format says plainly when it cannot')
        page.locator('#searchInput').fill('cat'); page.locator('#replaceInput').fill('bird'); page.once('dialog', lambda d: d.accept())
        page.locator('#replaceButton').click()
        page.wait_for_function("document.querySelector('.cm-content').innerText.includes('bird dog bird')"); print('PASS Replace all changed every match')
        page.locator('[data-panel="changes"]').click(); page.locator('#pointsList').get_by_text('Before replacing').wait_for()
        page.once('dialog', lambda d: d.accept()); page.get_by_role('button', name='Return to this').first.click()
        page.wait_for_function("document.querySelector('.cm-content').innerText.includes('cat dog cat')"); print('PASS the restore point undoes the replace')
        assert not errors, errors
        browser.close()
finally:
    server.terminate()

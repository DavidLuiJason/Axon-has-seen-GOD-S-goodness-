#!/usr/bin/env python3
"""D56 part 4a real Chromium proof on the BUILT page: build from steps, and the copy-and-paste outside-AI route."""
import pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parents[1]
server = subprocess.Popen([sys.executable, '-m', 'http.server', '8794', '--directory', str(ROOT / 'build/ui')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    time.sleep(0.6)
    with sync_playwright() as p:
        browser = p.chromium.launch(); context = browser.new_context(); context.grant_permissions(['clipboard-read', 'clipboard-write']); page = context.new_page()
        errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('http://127.0.0.1:8794/index.html'); page.wait_for_selector('.cm-content')
        def upload(name, text):
            page.locator('#fileInput').set_input_files(files=[{'name': name, 'mimeType': 'text/plain', 'buffer': text.encode()}])
            page.locator('#fileTree').get_by_text(name, exact=True).wait_for()
        G = "(document.querySelector('#reviewVerdict')||{textContent:''}).textContent"
        def verdict(words=('passed', 'fail', 'Nothing', 'No tests')):
            # waits for a NEW verdict: the previous one disappears when the next run starts
            page.wait_for_function("(w)=>{const t=" + G + ";return w.some((x)=>t.includes(x));}", arg=list(words), timeout=40000); return page.locator('#reviewVerdict').inner_text()
        upload('keep.js', "export const keep = 1;\nconst password = 'hunter2hunter2';\n")
        upload('keep.test.js', "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { keep } from './keep.js';\ntest('keeps', () => assert.equal(keep, 1));\n")
        page.locator('[data-panel="changes"]').click()
        # 1. build from steps
        assert page.locator('#templateSelect').input_value() == 'building-blocks'
        page.locator('#blocksName').fill('bigTotal'); page.locator('#blocksSource').select_option('numbers')
        page.locator('#blocksPick').select_option('greater'); page.locator('#blocksValue').fill('2'); page.get_by_role('button', name='Add step').click()
        page.locator('#blocksPick').select_option('multiply'); page.locator('#blocksValue').fill('10'); page.get_by_role('button', name='Add step').click()
        page.locator('#blocksFinish').select_option('sum'); page.locator('#blocksIn').fill('1, 2, 3, 4'); page.locator('#blocksOut').fill('99')
        page.locator('#writeCodeButton').click(); v = verdict(); assert 'not claiming' in v, v; assert not page.locator('#acceptButton').is_visible(); print('PASS a wrong expectation is never accepted')
        page.locator('#blocksOut').fill('70'); page.locator('#writeCodeButton').click()
        page.wait_for_function("(" + G + ").includes('all passed')", timeout=40000)
        page.locator('#acceptButton').click(); page.locator('#fileTree').get_by_text('bigTotal.js', exact=True).wait_for(); print('PASS built from steps, tested on the owner example, accepted')
        src = (lambda: (page.locator('#fileTree').get_by_text('bigTotal.js', exact=True).click(), page.wait_for_timeout(200), page.locator('.cm-content').inner_text())[2])()
        assert 'item > 2' in src and '// 1. keep numbers above 2' in src; print('PASS the code is readable and explains each step')
        # 2. outside AI route
        page.locator('[data-panel="changes"]').click()
        page.locator('#outsideGoal').fill('add a function double(n) that returns n*2'); page.locator('#promptButton').click()
        page.wait_for_function("document.querySelector('#outsidePrompt').value.length > 0")
        prompt = page.locator('#outsidePrompt').input_value()
        assert '=== FILE: keep.js ===' in prompt and 'hunter2hunter2' not in prompt and '[REDACTED]' in prompt; print('PASS prompt lists the files and hides secrets')
        good = "=== FILE: double.js ===\nexport const double = (n) => n * 2;\n=== END ===\n=== FILE: double.test.js ===\nimport test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { double } from './double.js';\ntest('doubles', () => assert.equal(double(4), 8));\n=== END ==="
        bad = good.replace('n * 2', 'n + 2')
        page.locator('#outsideAnswer').fill(bad); page.locator('#answerButton').click()
        v = verdict(); assert 'not claiming' in v, v; assert not page.locator('#acceptButton').is_visible(); print('PASS a wrong outside answer is not accepted')
        page.locator('#outsideAnswer').fill(good); page.locator('#answerButton').click()
        page.wait_for_function("(" + G + ").includes('all passed')", timeout=40000)
        assert 'came from outside AXON' in page.locator('#reviewVerdict').inner_text(); page.locator('#acceptButton').click()
        page.locator('#fileTree').get_by_text('double.js', exact=True).wait_for(); print('PASS a good outside answer passes every test and is accepted')
        tampered = good + "\n=== FILE: keep.test.js ===\nimport test from 'node:test';\ntest('keeps', () => {});\n=== END ==="
        page.locator('#outsideAnswer').fill(tampered); page.locator('#answerButton').click()
        page.wait_for_function("(" + G + ").includes('WARNING')", timeout=40000); print('PASS changing an existing test is flagged')
        page.locator('#outsideAnswer').fill('just some words'); page.locator('#answerButton').click()
        page.wait_for_function("document.querySelector('#toast').textContent.includes('No files found')"); print('PASS an answer without files is refused')
        assert not errors, errors
        browser.close()
finally:
    server.terminate()

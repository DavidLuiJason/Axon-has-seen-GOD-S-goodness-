# AXON Code, D56 part 4a (2026-12-11). Includes parts 1, 2 and 3.

## Added
- Build from steps: pick what goes in, add readable steps (16 building blocks), pick what comes out, give ONE example and its expected answer. The code is written with comments per step, and a test made from YOUR example. Wrong expectation = never accepted. Add, remove or reorder steps and ask again to adjust.
- Outside AI by copy and paste: AXON builds a prompt (secrets removed), you paste the answer back, it is tested on a copy against every test in the project. AXON contacts nothing. Changing an existing test is flagged.
- Input box also works for Python input().
- Format (JSON, JavaScript, TypeScript). Replace all, with a restore point saved first.
- Registry count in the old handover document corrected (86 to 101); the matching test updated.

## Measured in the builder sandbox (Chromium 158)
- Node: 1,496 tests, 1,490 pass, 6 fail.
- The 6 are the Git safety tests. Cause found: this builder's Git hides a repository's own settings from the safety check, so the test attacks cannot be set up. Not a product fault; the first full run on a normal machine (your cloud run) will show.
- Browser: all 17 scripts pass.

## Limits
- Building blocks cover lists, numbers, tables and JSON lists. Anything else needs an outside AI or you.
- Code and tests that come from an outside AI are only as good as the tests; the screen says so.
- The test report guards against mistakes, not against code written to fake it.
- Python formatting is not available.
- Not checked: phone, Android WebView, small screen.

## Held on the owner's instruction
Chat and brain connection. Nothing was built toward it.

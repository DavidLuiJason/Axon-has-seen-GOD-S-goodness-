# AXON Code, D56 part 1 (2026-12-10)

## Added
- Run a whole project: imports between files, TypeScript, CommonJS, JSON. Errors name the file and line.
- "Run tests" on the page itself (part of node:test and node:assert). No report means not proven.
- Open a zip; keep pictures and other non-text files unchanged; export them again.
- Search all files and jump to the line. Preview shows project pictures.
- Stop updates the status at once. A new run clears the old "Completed" text.

## Measured in the builder sandbox (Chromium 158)
- Node: 1,483 tests, 1,476 pass, 7 fail. The same 7 failed before these changes (6 Git safety tests, 1 registry count).
- New browser proof (tests/d56-browser.integration.py): 8 of 8 steps pass on the built page.
- Browser scripts that passed before still pass; r14-r1 now passes too.
- Still failing, as before: round4-browser (test page cannot load a module), round12-workbench-ui (timeout, cause not found), r14-r6-acceptance (stops at a disabled button). cx7-s1-python-frame fails: it looks for a Pyodide file the pack does not contain.

## Tests changed on purpose (please check)
- Size limit: the 16 MiB limit now covers the app (without Python) and, separately, the Python pack. The compiler added 3.4 MiB.
- Import: binary and 2 to 16 MB files are now kept as bytes instead of skipped.
- Run: TypeScript is now accepted; the refusal message changed.
- One slice marker, one output-limit wording, four new screen-contract entries.

## Limits
- No before/after hooks, mocks or outside packages. Multi-file runs share the 1 MiB script limit.
- The test report guards against mistakes, not against code written to cheat it.
- Empty folders in a zip are not kept. Line endings of EDITED Windows files were not checked.
- Not checked: phone, Android, screen layout on a small display.

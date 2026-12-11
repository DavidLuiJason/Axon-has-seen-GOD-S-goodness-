# AXON Code, D56 part 3 (2026-12-11). Includes parts 1 and 2.

## Added
- Run works on .py files: a fresh locked-down frame each run, the project's own files can be imported, Stop and a 10 second limit work.
- The last open file reopens after a restart.

## Faults found and fixed
- The Python frame asked for a file the Pyodide version does not have, so it could never load.
- An endless Python loop froze the whole page. Python now runs in a background worker.

## Measured in the builder sandbox (Chromium 158)
- Node: 1,486 tests, 1,479 pass, 7 fail (6 Git safety tests, 1 registry count; all failed before D56; cause not investigated).
- Browser: all 15 scripts used here pass, including the four that failed before.

## Old tests changed (please check)
- round4 and round12 harnesses now bundle the code instead of joining files by hand.
- round4: the column of a stack overflow is no longer checked (it differs between Chromium versions).
- r6: Python is run with the Run button; two test races on rename and move fixed.

## Limits
- The page loads Python from files next to it. Downloading and removing the pack on the phone is not built.
- input() has no box to type into yet. Python runs are not listed under Jobs. No extra Python packages.
- Not checked: phone, Android WebView, small screen.

## Held on the owner's instruction
Chat and brain connection: the brain plan has changed and will be planned together. Nothing was built toward it.

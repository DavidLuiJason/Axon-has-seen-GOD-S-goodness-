# AXON CODE: COMPLETION REPORT V2 AND REMAINING LIST (DT1, 2026-12-01)

Supersedes the first report. Written after Continuation 8 (this merge). Labels: MEASURED (counted by me), REPORTED (someone else wrote it), ESTIMATE (my judgment), NOT RUN.

## 1. Headline

| Measure | Before this merge | After this merge |
|---|---|---|
| Overall completion | about 38% (ESTIMATE) | **about 44% (ESTIMATE)** |
| LIVE by the roadmap definition | 0% | **0%** (the tile is still coming-soon, nothing is proven in a browser or on a phone) |
| Capability registry | 86 rows, 46 TESTED | **101 rows, 55 TESTED, 26 NOT RUN, 12 BLOCKED, 6 BUILT, 2 NOT IMPLEMENTED** (MEASURED, derived by script) |
| `verify:final` verdict on the registry | did not exist | **PASS_NODE_ONLY**: browser 3 of 22 TESTED, phone 3 of 14 TESTED (MEASURED) |
| New Node tests | | 68 new, all passing here (MEASURED); every new engine has a negative test and a mutant that proves the test can fail |

The jump is small because the weak gates did not move: nothing ran in Chromium and nothing ran on a phone. That is the honest reason, not a lack of work.

## 2. The six gates

| Gate | Weight | Before | After | Points | Note |
|---|---:|---:|---:|---:|---|
| A Engines, Node-proven | 25 | 90% | 93% | 23.3 | Reader, coder, security lane, budgets, dispatcher, hardening added; blocked rows remain |
| B Browser workbench source | 15 | 70% | 80% | 12.0 | Save-before-run, queued dispatch, Python frame source; no Run Python button |
| C Real-browser proof | 15 | 0% | 0% | 0 | Workflow written, never run |
| D Android and phone | 15 | 10% | 10% | 1.5 | Steps written, nothing compiled |
| E Main-app integration | 20 | 10% | 12% | 2.4 | Plans and decisions written; root files untouched on purpose |
| F Plan features | 10 | 10% | 45% | 4.5 | Reader, coder loop and templates, security lane: engines only |
| **Total** | 100 | 37.5 | | **43.7** | |

## 3. Status of every item on the first list (42 items)

Count: DONE 11, NOT DONE 11, NOT RUN 5, PLAN WRITTEN 5, PARTIAL 4, DECIDED 2, REPLACED 1, READY 1, STEPS WRITTEN 1, PROMPT WRITTEN 1.

| ID | Item | Status | Detail |
|---|---|---|---|
| ACX-01 | Owner sends browser logs | REPLACED | Replaced by the cloud workflow (ACX-09): the logs now come from one button press |
| ACX-02 | S1 Python in a sandboxed frame | PARTIAL | Frame source and parent protocol done, 11 Node tests with mutant. Chromium acceptance written, NOT RUN. No Run Python button in the workbench yet |
| ACX-03 | S2 worker setup scope | DONE | Function scope plus prototype scrub, 5 vm tests with mutant. Browser probe NOT RUN |
| ACX-04 | S3 save before run | DONE | saveAll() before worker creation, run cancelled if save fails. Checked by source order only |
| ACX-05 | S4 queued jobs start by themselves | DONE | RunDispatcher wired into Run, Pause and Cancel; 9 Node tests with mutant. Browser NOT RUN |
| ACX-06 | S5 verify:final | DONE | Verdict ladder, 7 tests with mutant. Current real verdict on the registry: PASS_NODE_ONLY |
| ACX-07 | S6 honest refresh | PARTIAL | Registry regenerated (101 rows) and addenda added; older numbers inside other docs are noted, not rewritten |
| ACX-08 | Brain in-page entry and completion checklist | NOT DONE | Needs main app wiring first |
| ACX-09 | Cloud verify workflow | READY | File written at axon-code/ADD_BY_HAND/axon-code-verify.yml; the owner must add it by hand (zips cannot install workflows) |
| ACX-10 | Run every Chromium script | NOT RUN | Waits for ACX-09 |
| ACX-11 | Real IndexedDB reload proof | NOT RUN | Waits for ACX-09 |
| ACX-12 | CodeMirror and xterm mount | NOT RUN | Waits for ACX-09 |
| ACX-13 | Pyodide in a real browser | NOT RUN | Waits for ACX-09 and the S1 acceptance script |
| ACX-14 | TypeScript version drift 5.8.3 vs 6.0.3 | NOT DONE | The cloud clean install will show which one resolves; sandbox used 6.0.3 and built clean |
| ACX-15 | Reproducible clean install | NOT RUN | The workflow's npm ci step is the evidence |
| ACX-16 | Language server on phone | DECIDED | D3: desktop only. No builder time |
| ACX-17 | npm and pip on phone | DECIDED | D4: not available on the phone, permanently |
| ACX-18 | Other blocked rows (formatter, native compiler, pause/resume host) | NOT DONE | Formatter should reuse the main app Code Formatter engine; pause/resume waits for Android |
| ACX-19 | Compile Kotlin plugin in the app | STEPS WRITTEN | axon-code/docs/AXON_CODE_ANDROID_STEPS.md; needs the cloud Android build |
| ACX-20 | SAF grants and notification behaviour | NOT DONE | Android phase |
| ACX-21 | WebView proof on the two phones | NOT DONE | Owner, after an APK contains AXON Code |
| ACX-22 | Device checklist on both phones | NOT DONE | Owner |
| ACX-23 | Per-tier budgets | DONE | Engine with 3 tiers, all ESTIMATE; not yet read by the UI |
| ACX-24 | FL6 size plan | PLAN WRITTEN | axon-code/docs/AXON_CODE_MAIN_APP_WIRING.md section 1 |
| ACX-25 | How it ships inside the app | PLAN WRITTEN | Section 2 |
| ACX-26 | Files guard and root tests | PLAN WRITTEN | Section 3; root edit left for the next root merge |
| ACX-27 | Gateway through the brain's one door | PLAN WRITTEN | Section 4; root edit not made |
| ACX-28 | Engine descriptor and engine-truth alignment | NOT DONE | Root edit |
| ACX-29 | Approvals through the permission broker | PLAN WRITTEN | Section 5 |
| ACX-30 | AI Studio screen | PROMPT WRITTEN | Screen not built |
| ACX-31 | Flip tile to available | NOT DONE | Gated on proofs listed in section 6 |
| ACX-32 | AC1 Code Reader | DONE | Engine for JavaScript, TypeScript, JSON, CSS, HTML; 14 tests with mutant. Not wired to the screen or chat |
| ACX-33 | AC4 chat actions | NOT DONE | Needs ACX-27 |
| ACX-34 | CODER slot | PARTIAL | Loop plus three templates pass real node --test; outside model NOT IMPLEMENTED (D1) |
| ACX-35 | AC5 security lane | PARTIAL | Engine with scope file, 9 tests with mutant; no chat or screen surface |
| ACX-36 | Competitor trials | NOT DONE | Owner and Grok |
| ACX-37 | Search, compare, save as zip checks | NOT DONE | Confirm against the checklist |
| ACX-38 | Plan to build mapping | DONE | Addendum in docs/AXON_CODE_PLAN.md |
| ACX-39 | Stale progress file | DONE | resumeRule refreshed, continuation8 block added |
| ACX-40 | S-label clash | DONE | Renamed CX7-S1 to CX7-S6 in new files and workstream |
| ACX-41 | Workstream names a base zip not present | DONE | Owner explained: the repo is new, files moved. Workstream updated |
| ACX-42 | Screens-first ordering note | DONE | No change needed |

## 4. What is left (everything marked NOT DONE, NOT RUN, PARTIAL, READY, PLAN or PROMPT)

Order, foundation first:

1. **Owner, 2 minutes:** add `axon-code/ADD_BY_HAND/axon-code-verify.yml` as `.github/workflows/axon-code-verify.yml` (GitHub UI, "Add file"). Run "axon-code-verify" once. Send me the artifact `axon-code-ci-results` and the log text of the step that failed first. This one action unlocks ACX-10 to ACX-15 and tells us the truth about the browser.
2. **DT1 round 2:** read the logs from the top, fix what the real browser breaks (expect several failures; nothing has ever run). Add the Python Run button once the frame passes. Wire code reader, budgets and queue messages into the workbench screen contract.
3. **DT1 root merge (needs the owner to say go, because it touches shared root files):** ACX-26 to ACX-29 following `AXON_CODE_MAIN_APP_WIRING.md`.
4. **AI Studio:** the screen, from `AXON_CODE_AI_STUDIO_SCREEN_PROMPT.md` (ACX-30).
5. **Android:** compile in the cloud, then the owner's phone proof (ACX-19 to ACX-22, ACX-23 measurement).
6. **Chat surface:** code reader, security lane and coder through the brain (ACX-33, ACX-34 outside model, ACX-35 surface), then rival trials (ACX-36).
7. **Flip the tile** only when the gate in the wiring doc passes (ACX-31).

## 5. What I could not do in this run, and why

- Run any Chromium script: the authoring environment has no network, no vendored Pyodide, no jsdom or fake-indexeddb, and no Android toolchain.
- Run the full `verify:director` here: 22 existing test files fail to start for the same missing-package reason. They fail identically on the untouched zip (MEASURED, per-file comparison), and no file that passed before fails now.
- Edit root files: other accounts are changing the brain, and the root guards could not be run here.

## 6. How to read the next merge
Every claim moves only with a registry row. Rows that say NOT RUN stay NOT RUN until a log shows otherwise.

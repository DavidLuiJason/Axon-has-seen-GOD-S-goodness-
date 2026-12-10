# OLD REPO VS NEW REPO: WHAT WAS LOST, WHAT WAS REMOVED ON PURPOSE
By the AXON Web Director (Claude account; Director number not yet given by the owner). 2026-12-01.
Compared by script, every path and every byte (MEASURED): old repo zip Axon-does-not-deserve-God-s-grace--main__54_.zip (last merge 2026-11-19, 5,140 files) against the new repo zip Axon-has-seen-GOD-S-goodness--main__10___6_.zip (NOW.txt 2026-12-01, 5,411 files).

## RESULT
Only 27 files exist in the old repo and not in the new one. The other 5,113 paths exist in both; 91 of those differ and in every case the new file is the newer one. No AXON Web file was lost. AXON_WEB_D204_ROUND12.zip (EmbeddedWeb.java, embeddedWebService.ts, close-all moved to one menu, Upload File wording, glow tint on all tab kinds, tab page pictures) is NOT in the old repo either: it was delivered on 2026-11-20 and never merged anywhere.

## CLASSIFICATION OF THE 27 (evidence in the last column)
| Files | Verdict | Evidence |
|---|---|---|
| .github/workflows/axon-code-vendor-pack.yml, axon-code-verify.yml, find-file.yml | NOT CARRIED OVER BY PROCESS (not a deliberate removal that anyone recorded). Intent UNKNOWN: ask the AXON Code Director whether he wants them back | The new repo has only axon.yml in .github/workflows. A workflow can never be moved by zip or by the auto-unpack (the GitHub token cannot write workflow files); each one has to be added by hand on GitHub, and only axon.yml was. No file in the new repo mentions the three. All three are manual-start only (workflow_dispatch) and never change the repository. |
| 24 files under .axon-held/ (8 old merge sets) | ON PURPOSE / BY DESIGN, not lost. A .held file is a copy the auto-unpack set aside because it clashed with a newer file; it is never part of the app | 5 of the 24 are byte-identical to the file now live in the new repo (sortModeWords.test.ts, external.ts x2, repair.ts x2): fully carried. The other 19 are older copies of files that exist in the new repo in a newer form (similarity 0.69 to 1.00 to the live file). The new repo has its own newer .axon-held sets. |

## THE 91 FILES THAT DIFFER (new is newer)
Examples: TopBar.tsx (old has the AXON pill, new removed it on purpose: owner decision of 2026-11-17); Composer.tsx (old shows a "voice engine is staged" notice, new has the real recording view); webUiService.ts and axonBrowserPlugin.ts (old returns only the preview service, new selects the native Android bridge); BrowserActivity.java, BrowserPlugin.java, axon_page_agent.js (new has the R4 port and the page-agent hardening); src/brain/mind/orchestrator/toolVerifiers.ts (old held a 107-line second copy, new re-exports the single engine in src/safety on purpose because the copy broke three guard tests). The folder src/components/web/ exists only in the new repo.

## WHAT THIS ZIP DOES
It adds only new files, all under docs/: this report, the AXON Web plan, and the three workflow texts kept as .yml.txt (docs/workflows_pending/). It cannot add the workflows themselves: the auto-unpack skips .github/workflows/ and would not run them anyway. To put one back, upload its file by hand through GitHub (Add file > Upload files) into .github/workflows/ and remove the .txt ending; the loose .yml copies are delivered next to this zip for that.
It touches no shared file (NOW.txt, MERGE_TAG.txt, DIRECTOR_NAP.txt, package.json, files.lock, guard).

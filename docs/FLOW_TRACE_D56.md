# FLOW TRACE (S0, Director D56, 2026-12-01)
IMPORTANT, said plainly: the stage list asks to "trace the 14 flows", but NO file handed over (handoff, roadmap, repo docs, Untitled 36) defines which 14 flows are meant; the D96 plan file was never supplied. So this is a MEASURED trace of the paths that `orchestrator.ask()` really takes today, read from `src/brain/mind/orchestrator/orchestrator.ts` and matched to the test labels in `tests/orchestrator.test.ts`. It happens to come to 14 paths; that is NOT a claim that it equals the plan's 14. When the D96 plan file turns up, compare and log the difference in `INTAKE_LOG.md`.
Evidence labels: READ = from the code (static, not runtime proof); TEST = a named check that runs and passes (orchestrator 233 checks, 0 failed, measured 2026-12-01).
| # | Flow | What happens | Mode | Evidence |
|---|---|---|---|---|
| 1 | Off | Brain answers; nothing is checked, nothing recorded | off | TEST A01, D22 |
| 2 | Plain tool turn, good | Brain answers, recheck PASSED, council gate, reflection clean, CORTEX tap records, reply unchanged | shadow, on | TEST A06, A07 |
| 3 | Tool turn, answer fails its own recheck | shadow: recorded as a MISTAKE candidate, reply unchanged. on: reply held back and said so | shadow / on | TEST A02, A03, A04, A05 |
| 4 | Tool turn, recheck unclear or unchecked | Marked unclear, never blocked | both | TEST A14, A15 |
| 5 | Non-tool answer | Untouched, no tap | both | TEST A18 |
| 6 | Old counting handler | The legacy text handler's counting answer is rechecked as the text counter | both | TEST orchestratorOldCount O1 to O5 (D57) |
| 7 | Missing text: ask | A tool found without its text: on asks once; shadow only records "would ask" | on / shadow | TEST D01, D09, A08, A09 |
| 8 | Open question answered | The owner's answer is placed into the request, rechecked on the filled text, question closed | on | TEST D02, D03, D04 |
| 9 | Open question cancelled, parked or expired | Cancel drops it; a new request parks it; an old question expires | on | TEST D05, D07, D08, D12 |
| 10 | Repair asks "Did you mean ...?" | yes runs the repaired reading, no runs the exact words, anything else drops the question | on | TEST A10, A11 here; the yes / no / cancel / other branches are in `orchestratorOnChat` R10 to R22 (NOT RUN here: needs jszip) |
| 11 | Plan step held on an ASK | yes carries on from the held step, no or cancel ends the plan, moving on drops it; earlier steps never run twice | on | TEST planApproval J01 to J20 (D57 correction: the yes, no and other branches ARE covered) |
| 12 | Outside-AI request waiting for approval | yes sends exactly what was shown; no or cancel never sends; anything else drops it | on | TEST outsideAi Q01 to Q12 (D57 correction: the yes, no and other branches ARE covered) |
| 13 | Council note | A non-PROCEED judgment is told to the owner in plain words after the tool ran | on | READ (JOB 5), TEST D17, D18 |
| 14 | Learning side: reflection, journal, save and load | Mistake/lesson candidates, prediction journal, save and restore to storage | both | TEST A13, D19, D20, F12 to F19 |
## Findings (what the trace shows)
1. Flows 11 and 12 (held plan, held outside-AI request) have no check of their yes, no and other branches at the orchestrator level, and flow 6 has none either: a proof gap to close (a small Director test per flow, `on` mode) before S17 relies on them. Flow 10 is covered by `orchestratorOnChat` R10 to R22, which could not run here (needs jszip: run it in the real repo).
2. The CORTEX tap runs only on flows 2, 3, 4 and 7 (a tool turn or an ask). Flows 8 to 12 produce no tap record, so shadow agreement counts say nothing about them.
3. With the optional `shadowFeeds` option (this merge) the tap also records alternatives and look-ahead on those same flows; replies are identical with and without it (shadowFeeds test, 13 checks).
4. Nothing in production passes `shadowFeeds` yet; `createOrchestrator(..., { mode })` in `src/brain/orchestratedBrain.ts` does not. Passing it needs the app-level collection of admission facts (see `docs/S0_STATUS_D56.md`).

D57 CORRECTION: finding 1 above is closed. Flows 6, 11 and 12 each have orchestrator-level tests (orchestratorOldCount, planApproval, outsideAi). Finding 4 is closed: appShadowFeeds passes the feeds in SHADOW.

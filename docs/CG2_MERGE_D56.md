# CG-2 merge record (D56, 2026-11-30)
Source: ChatGPT return AXON-CG2-FORESIGHT-RETURN.zip (a PARTIAL return: adapter + 28-check test; property test, mutants, case 6 and the integration case were reported NOT RUN / NOT MET). D56 completed it.
## Added
- src/brain/mind/cortex/adapters/cortexS8ForesightAdapter.ts: pure buildForesightAdvice (task graph -> foresight Situation -> typed advice). Unwired, shadow only.
- tests/cortexS8ForesightAdapter.test.ts (ChatGPT, 28 checks; its integration check was changed to the corrected behaviour).
- tests/cortexS8ForesightAdapterD56.test.ts (D56: case 6, real-graph integration, 300 seeded graphs vs independent brute force, 2 survivor tests; 1458 checks, 282 graphs compared).
## Changed
- package.json: test:kernel now also runs cortexTap, cortexAdaptersD84, ownerDecisionsD0, protocolRegistry, cortexS3CapabilityView (the DT4 package.json edit had NOT reached the repo) and both S8 tests.
- docs/ROADMAP.md: replaced v21.2 with the owner's v21.3 file, unedited (the repo still held v21.2 while NOW.txt said v21.3). docs/ROADMAP_STATUS_NOTE.md says it is outdated but newest.
- NOW.txt.
## Defect found and fixed by D56
The real task graph (cortex/taskGraph.ts stateFor) marks an item BLOCKED when it only waits for unfinished dependencies. The first adapter treated every BLOCKED item as blocked from outside, so every real graph with a dependency gave NO_PLAN. Fixed: BLOCKED counts as outside-blocked only when all its dependencies are already satisfied. Limit: an item blocked from outside AND waiting on a dependency is planned as waiting (the graph does not keep the difference).
## Proven (MEASURED, tsx, real repo copy)
New tests pass; foresight 3264, cortex08TaskGraph 16, cortexTap 6, cortexS3CapabilityView 33997, protocolRegistry 35, cortexAdaptersD84 58, cortex12Facade 67, brainBoundary, meaningNoPhrases (128 files, 261 checks), mindPipeline 280, roadmapSize all pass. 12 of 12 deliberate mutants caught (ChatGPT's NOT RUN mutants rerun by D56). Mini-base strict tsc: 0 errors.
## NOT proven
Full-repo tsc and a chained `npm run test:kernel` NOT RUN (no node_modules; liveAdmission still red, docs/CI_FAILURES_D84.md). The adapter is not called by anything; advice is never permission. Engine limits: depth 8 (TOO_LARGE above 8 open items), irreversible steps counted not placed last, chances HYPOTHESIS 0..100.

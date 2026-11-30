# CG-1 merge record (DT4, 2026-11-30)
Source: ChatGPT return AXON-CG1-CORTEX-S3-RETURN.zip, built on mini-base from repo "main (10)" (D0 owner-decisions merge). Base src files were byte-identical to the full repo.

## Added
- src/brain/mind/protocol/protocolContract.ts, protocolRegistry.ts (read-only VIEW; nine separate facets, never one enabled flag; Council's 9 seats listed as ownerSystem COUNCIL)
- src/brain/mind/cortex/adapters/cortexS3CapabilityView.ts (pure buildCapabilityView, all sources injected)
- tests/protocolRegistry.test.ts, tests/cortexS3CapabilityView.test.ts, tests/fixtures/cortexTapGolden.json (300 inputs taken BEFORE the tap edit)
## Changed
- src/brain/mind/orchestrator/cortexTap.ts: optional `capabilityView` input; with it, result adds alternativesSeen + brainToolChosen. Absent = byte-identical.
- package.json: test:kernel now also runs cortexTap, cortexAdaptersD84, ownerDecisionsD0 (were missing), protocolRegistry, cortexS3CapabilityView.
- NOW.txt (this record).

## Verified by DT4 (real runs, tsx, full repo copy)
- protocolRegistry 35, cortexS3CapabilityView 33997, cortexTap 6, cortexAdaptersD84 58, ownerDecisionsD0 102, cortex12Facade 67, budgetView 673: all 0 failed.
- Repo guards: brainBoundary OK, meaningNoPhrases OK (127 files, 259 checks), mindPipeline 278 OK, roadmapSize 111 OK (roadmap untouched).
- Golden: ORIGINAL cortexTap.ts over the 300 fixture inputs = 0 mismatches (fixture is truly pre-edit); edited tap passes the same fixture.
- DT4 re-broke 4 things on purpose (tap strictest-permission inverted; sends/spends/deletes rule dropped; UNKNOWN admission treated as live; unreadable permission becomes ALLOW): all 4 caught. ChatGPT reported 10/10 of its own.
- Type check of the 3 new/edited source files under strict: 0 errors (the full-repo tsc was NOT RUN: no node_modules here).

## NOT proven
- Full `npm run test:kernel` end to end (NOT RUN; each test ran alone). liveAdmission fails on the UNTOUCHED repo too (known, docs/CI_FAILURES_D84.md); a chained test:kernel will stop there, so fix that first or run the tests singly.
- No real source is wired: Charter decide(), liveAdmission facts, budgetView, ACTION_SCHEMAS still to be injected (S3 finish). Nothing calls buildCapabilityView outside tests. Registry entries are catalogue defaults (version 1, REGISTERED), not claims that a part is operational. Metadata is not security: the real check must still run at execution time.
- Kinds the owner may want to review: cortexA1Knowledge ACTION/EXTERNAL/needsPermission (conservative guess), taskGraph and reconcile as JUDGMENT, verifyRecover as MONITORING.

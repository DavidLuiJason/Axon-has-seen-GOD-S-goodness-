# S3 finish (D56, 2026-12-01)
## Added
- src/brain/mind/cortex/adapters/cortexS3RealSources.ts: buildRealCapabilitySources(facts) returns the view's five sources from REAL modules, plus explain(toolId). permissionOf = Charter broker decide() for each Charter action the tool's schema effects map to (table EFFECT_CHARTER_TARGET), strictest wins, origin 'axon'; a tool with only 'shows-result' touches no Charter lane and is ALLOW code PURE_LOCAL (same as the tap's assumption); no schema, unreadable or missing-from-Charter = NEVER. admission = liveAdmission admissionProblems() on caller-collected facts (none = UNKNOWN). resourceOf = budgetView outcome on a caller-supplied input (none or invalid = UNKNOWN). schemas = ACTION_SCHEMAS.
- tests/cortexS3RealSources.test.ts (23 checks, pure) and tests/cortexS3RealWiring.test.ts (69 checks, feeds the real registries: 66 real tools, 18 LIVE, 48 not live; permissions ALLOW 40, ASK 26, NEVER 0; every tool switched ON is LIVE).
## Found and fixed
- liveAdmission was red because act.loan-calculator and act.split-bill were missing from registerAxonTools.ts (D84's CI_FAILURES note says they were added; that edit and the regenerated golden were not in the repo). Restored both (finance.loan, finance.split). liveAdmission: 50 checks pass; liveBrainLoan 6 pass.
- tests/fixtures/brainGolden.json: only the 4 ability-list replies (help, what can you do, What can you do?, what tools do you have?; field content) regenerated, as D84 described. brainGolden: 79 messages, 242 field checks pass.
- NOW.txt must keep the pointer to DIRECTOR_NAP.txt (tests/directorNap.test.ts). The earlier AXON-D56-CG2-merge.zip NOW.txt lacked it: this zip replaces it.
## Owner decisions this exposes
1. Camera and microphone are judged under Charter media.create (ASK). Change it in EFFECT_CHARTER_TARGET.
2. Tools that only show a result have no Charter lane; they are ALLOW. The Charter has no lane for AXON's own exact tools.
3. Resource answers stay UNKNOWN until a resource governor (stage S10) supplies real figures.
## Not proven
Nothing production calls the real view yet. Metadata is not security: the real Charter check still runs at execution. NOT RUN here (no node_modules): engineTruth, capabilityTruth (need jszip), full-repo tsc, a chained npm run test:kernel. Still red before and after: wireGenerated (stale live-tasks pin), liveBrainSplitBill (chat misses verbs; docs/CI_FAILURES_D84.md A).

# Next stages after CG-1 (D56, 2026-11-30)
Truth check against the repo (zip "main (10) (3)"): only CG-1 is merged (protocol registry, capability view with injected sources, optional tap field) plus the test-import lint fix. S0, S1, S2 and the wiring half of S3 are NOT done: no Task Record, no Protocol One, no DirectiveUnderstanding, the capability view has no real source, nothing calls it.
Source of the stage list: DIRECTOR_HANDOFF_D0_CG1.md (the D96 plan file was not in any handed zip; stage names are taken from that table).
## Parallel lanes now
| Lane | Job | Builder | Proof |
|---|---|---|---|
| A | CG-2: foresight adapter (S8 first slice): task graph -> look-ahead problem -> typed advice, pure, 2 new files | ChatGPT, prompt CG2_BUILDER_PROMPT.md + AXON-CG2-MINI-BASE.zip | Director reruns tests, 8+ mutants, real-repo guards |
| B | S3 finish: inject real Charter decide(), liveAdmission facts, budgetView outcome, ACTION_SCHEMAS into buildCapabilityView; shadow | Director | tests + a golden comparison; metadata is not security |
## Order after that
1 Director: S0 (trace the 14 flows, reconcile stale status docs, fix liveAdmission red test or log it). 2 Director: S1 Task Record + Protocol One skeleton. 3 Director: S2 real objective into the tap. 4 Director: wire CG-2 into the tap as an optional field (golden fixture, absent = byte-identical). 5 ChatGPT: S6 meaning producer of typed owner events. 6 Director: S4 need flags, S5 adapter A1 on the real dictionary, S7 adapter A2, S9 Council findings/fix cycle, S10 resource hook. 7 Later: S11 chat events and trace screen (owner approves design), S12 learning, S13 experiments, S14 protocol creation, S15 outside-AI sender, S16 relabel placeholders, S17 shadow measurement and staged activation.
## Known limits found while preparing CG-2
- The look-ahead engine counts irreversible steps but does not prefer them LAST; ties break by id. Worth a later Director decision (a ranking tweak in foresight/, with the foresight tests re-run).
- Engine depth is 8, so a task graph with more than 8 open items is reported TOO_LARGE; a roll-up design is needed before large plans.
- Look-ahead chances are HYPOTHESIS 0..100 until the prediction journal gives a measured basis.

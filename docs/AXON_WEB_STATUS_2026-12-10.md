# AXON WEB STATUS (AXON Web Director, Claude; Director number not yet given). 2026-12-10

## MEASURED BY ME THIS TURN (sandbox, node 22, no node_modules)
- 14 Web test files run with tsx: 377 checks passed, 0 failed (browserAxonAgent 20, browserAxonPageAgent 8, browserDeviceProfile 7, browserIncognitoStealth 13, browserLongTail 14, browserPageTools 4, browserParityMatrix 8, browserRuntime150 163, browserSavedBrowsing 25, browserSessionBoundary 6, browserSiteSimulation 50, browserTabGroups 5, nativeWebUiBridge 10, nativeWebUiService 44).
- Also passing: browserCommandGateway 25, browserStepGuard 48, pageToText 47, outsideAiGate 51, outsideAi 28, claimLabel, sourceRecord, linkAnalyzer.
- Could not run here: browserWebUiMock.test.ts and webUi.test.ts (missing package @capacitor/core in my sandbox; the cloud has it). NOT RUN.
- Full suite: NOT completed (over 280 s here). One failure seen before the time ran out: liveBrainCalculator.test.ts ("every answer is right"). Not a Web file; reported to whoever owns the brain tests; I did not investigate.
- Java, Android build, phone: NOT RUN (no Java or Android tools here).

## CORRECTIONS TO MY PLAN (AXON_WEB_PLAN_2026-12-01.md), found by reading the code
- WB11 (honest refusal without multi-profile WebView) already exists: BrowserActivity.java checks WebViewFeature and nativeWebUiService.ts shows the message. Only the phone proof is left.
- WB3 is partly done: the native host already restores persisted normal-tab URLs (browserParityMatrix.ts). Left: tab groups, pinned state, recently closed, and the per-tier tab budget.
- All other items stand.

## WHAT IS BLOCKED, AND BY WHAT
| Item | Blocked by |
|---|---|
| Embedded browser (WA2, then WB1 to WB10) | AXON_WEB_D204_ROUND12.zip not uploaded. It is in neither repo. Rebuilding Java blind would clash with it, and I will not hand over uncompiled Java as finished. |
| Registering the web.* tools (WC1) and brain hookup (WC2, WC3) | Hot files owned by the tools and brain Directors; needs the owner's order (decision D5) and a full golden run in the cloud. |
| Owner panel and indicator screens (WC4, WC5, WD2) | Ready to send: prompts/PROMPT_AI_STUDIO_WEB_OWNER_PANEL.md. |
| Independent audit (WE5) | Ready to send: prompts/PROMPT_GROK_WEB_AUDIT.md. |
| Phone proof, live-site matrix, device tiers (WE2 to WE4) | Needs the phone and the cloud build. |
| Stealth (WB6) | Owner decision 2026-12-01: leave it, build later. Flag stays false. |

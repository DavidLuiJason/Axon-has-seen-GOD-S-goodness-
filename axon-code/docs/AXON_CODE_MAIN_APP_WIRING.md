# AXON CODE: JOINING THE MAIN APP (ACX-24 to ACX-31)

Status: PLAN plus decisions. No root file of the main app was changed in this merge, on purpose: other accounts are editing the brain right now, the root guards and pinned-count tests cannot be run in the authoring environment, and a wrong root edit breaks the whole cloud build. Each step below names the exact file and the proof that must pass before the next step.

## 1. Size plan (FL6, ACX-24)
Measured by the builder (REPORTED, `build/ui/size-report.json`): initial JavaScript 834,327 bytes, lazy xterm chunks 432,996, optional Pyodide pack 13,532,188, total UI 14,817,006 (budget 16 MB).
Plan: ship the workbench JavaScript and CodeMirror inside the app (about 1.3 MB). Do **not** ship the Pyodide pack in the APK. It is an optional download on capable tiers (decision D2), checked against the manifest SHA-256 in `src/runtime/pythonFrame.ts` before it is ever used. xterm stays a lazy chunk that is not loaded on a phone (decision D4). Result: the APK grows by about 1.3 MB, under the 5 MB FL6 line. If anyone later bundles the pack, that needs its own FL6 plan.

## 2. How it ships (ACX-25)
1. `node axon-code/tools/build-ui.mjs` writes `axon-code/build/ui/`. The cloud build copies that folder to the main app's web assets under `axon-code/` (a copy step, not an import).
2. The main app opens it in its own screen (the AI Studio screen from `AXON_CODE_AI_STUDIO_SCREEN_PROMPT.md`) inside the same WebView, with the Content-Security-Policy the existing `ui/index.html` already declares.
3. Import boundary stays as is: `axon-code/` imports nothing from the main app (checked by `verify:director`).
Proof: the Chromium acceptance scripts run against `build/ui` in the cloud workflow, then the same folder inside the built APK on a phone (device checklist I-01).

## 3. Files guard (ACX-26)
`axon-code/` listed 327 files in its merge set before this merge and lists 352 after (MEASURED by counting `MERGE_SET.txt`). Register the folder with the repository's file guard rules in the **next root merge** (a Director task that touches `tools/`). Do not add `axon-code/tests` to the root `test:kernel`; run them with the new `axon-code-verify` workflow instead, which already installs what they need.

## 4. Gateway through the brain's one door (ACX-27)
The gateway (`axon-code/src/gateway/axonCodeGateway.ts`) is JSON in, JSON out, nine operations. The brain must reach it only through the existing runner door (`runnerSchema.ts`, FL12), as a tool the owner has enabled, never by importing it. Steps for the root merge:
1. Add an `axon-code` runner descriptor next to the other tool descriptors, `status: 'available'` is NOT set here; it stays `coming-soon`.
2. Route each of the nine gateway operations to one chat action row. The row already exists in `src/brain/mind/schema/actionSchemas.ts` (`axon-code | c a | write test`); add rows per operation instead of phrase matching (FL13).
3. Pasted code is MATERIAL, never an instruction. Running needs a visible Run action (the coder loop already enforces `userApprovedRun`).
Proof: engine-truth test, the brain boundary guard, and a fake-gateway end-to-end test in the root suite.

## 5. Approvals (ACX-29)
The gateway issues one-use approvals bound to the exact request hash. In the main app those approvals must be **issued by the permission broker** (the same "who issues owner approvals" question open in `NOW.txt`). Rules: destructive actions ASK; sending messages, money and account changes are NEVER done from this tool; an outside coder (D1) needs a per-use permission through the same broker. Until the broker exists, the gateway's own approvals are used only inside the workbench, and chat actions stay not-built.

## 6. Flipping the tile (ACX-31)
Change `coming-soon` to `available` **only when all of these are TESTED rows in the registry**: the gateway is wired (section 4), the screen exists (screen prompt), `verify:final` prints at least `PASS_BROWSER`, and one phone completed device-checklist I-01 and tasks 1 to 3. Then update the pinned tool counts on purpose (roadmap 7L 15).

## 7. Who does what
| Step | Who |
|---|---|
| Sections 2, 3, 4, 5 root edits | DT1 in a root merge, after the cloud run gives real logs |
| Screen | AI Studio, from `AXON_CODE_AI_STUDIO_SCREEN_PROMPT.md` |
| Cloud workflow | Owner adds `axon-code/ADD_BY_HAND/axon-code-verify.yml` once |
| Phone steps | Owner, from `AXON_CODE_ANDROID_STEPS.md` |

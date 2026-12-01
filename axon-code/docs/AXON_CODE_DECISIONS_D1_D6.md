# AXON CODE: OWNER DECISIONS D1 TO D6 (decided by DT1, 2026-12-01)

The owner said "decide yourself". These are Director decisions made on the owner's behalf. Each can be reversed by the owner at any time; a reversal needs a new line in this file. Reasons use the roadmap rules (foundation first, no lies, weakest device is the floor).

| # | Decision | Reason | What it changes |
|---|---|---|---|
| D1 | CODER slot = proven templates first (built), then an outside model as a **permissioned tool**; an on-device model is a later option, not planned now. Nothing leaves the phone to a coder without the owner's explicit permission per use. | Templates already pass their own tests; an outside model needs the main app's permission broker and a network provider, neither of which AXON Code owns. | `src/coder/` built. Outside-model connector stays NOT IMPLEMENTED (registry row `coder-outside-model-connector`). |
| D2 | Python on the phone is an **optional checksummed download**, off on the weakest tier, "ask first" on mid, optional on strong. | The Pyodide pack is 13.5 MB and loads a large runtime into memory. | `src/resources/tierBudgets.ts` encodes this as ESTIMATE until measured. |
| D3 | The language server is **desktop only**. The phone uses the TypeScript compiler diagnostics (JavaScript, can run in the page) once wired. | A language server spawns a real process; a WebView cannot. | Registry rows for LSP stay BLOCKED-by-decision on phone; no builder time spent. |
| D4 | npm and pip package installs are **not available on the phone, permanently**. Desktop host only. | They need operating-system confinement the WebView does not have. | Phone matrix says NOT AVAILABLE, honestly. The phone path for dependencies is: bring your own files. |
| D5 | Workspace = **files inside the app (IndexedDB) plus zip import and export** first. Device folders through the Android folder picker (SAF) come in the Android phase. | It works in a browser today and does not depend on the Android build. | Matches the existing workbench. |
| D6 | **DT1 owns** AXON Code engines, integration and verification. **AI Studio owns only the screen**. Nobody else edits `axon-code/`. | Several accounts are active at once; one owner per folder avoids collisions. | `workstreams/AXON_CODE.txt` says so. |

## What DT1 will not decide without the owner

- Turning the tile from coming-soon to available (needs the three proofs in `AXON_CODE_MAIN_APP_WIRING.md`).
- Spending money or connecting an outside model account.
- Changing the roadmap.

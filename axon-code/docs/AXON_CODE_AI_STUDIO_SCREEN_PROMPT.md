# PROMPT FOR AI STUDIO: AXON CODE SCREEN (ACX-30)

You build ONE screen for AXON, the owner's Android app. Do not touch anything else.

## Read first (all in the repo)
1. `axon-code/docs/AXON_CODE_SCREEN_CONTRACT.json`: every control id, its state and its disabled reason. You may only render controls that are in the contract.
2. `docs/AXON_CODE_SCREEN_READINESS.md`: what works and what does not.
3. `axon-code/docs/CAPABILITY_REGISTRY.json`: the status screen must read this file's statuses and show them as written.
4. The app's existing screens: copy their look exactly (colours, type, spacing, buttons).

## Rules (owner rules, not suggestions)
- A button that does not work is shown **disabled with its reason**. Never hide it, never fake it. Python Run, Pause and Resume, Terminal, Language server and package install stay disabled with the reason from the contract.
- The layout is fixed like the Calculator: typing, output and the soft keyboard never push controls around or shift the page.
- Tap targets at least 48 dp. Works one-handed on a 6.7 inch phone with 4 GB RAM.
- The screen shows these states in plain words: Ready, Running, Queued ("another job is running, it will start by itself"), Saved before run, Stopped, Failed with the message, Output limit reached.
- Show the run output exactly as the gateway returns it. Do not invent output.
- Status wording uses only the registry words TESTED, BUILT, NOT RUN, BLOCKED, NOT IMPLEMENTED. Never write "works", "supported" or "secure" where the registry says otherwise.
- The tile stays **coming-soon** in the tool catalog. You do not edit the catalog.

## Deliver
One folder with the screen files and a short note listing each control id you used and each you left disabled. Do not change `axon-code/ui/workbench.js` behaviour; if the contract is missing something, list it in the note and stop.

## Not your job
Brain wiring, approvals, Android native code, tests of engines.

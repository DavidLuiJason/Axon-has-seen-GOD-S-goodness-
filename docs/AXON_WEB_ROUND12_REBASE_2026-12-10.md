# ROUND 12 (D204, EMBEDDED BROWSER) REBASED ONTO THE CURRENT REPO
By the AXON Web Director (Claude; Director number not yet given). 2026-12-10.

Round 12 was built on an older snapshot, so dropping its zip in as it was would have deleted newer work (the Gradle 429 retry block in scripts/apply-android-overlay.sh, the screen-reader registration in src/main.tsx, D56's native bridge in webUiService.ts and BrowserPlugin.java, the native-state sync in mockWebUiService.ts). This merge keeps every newer line and adds only round 12's changes.

New files: EmbeddedWeb.java, embeddedWebService.ts, installAndroidWebUi.ts, tests/browserEmbeddedService.test.ts.
Taken as round 12 wrote them (identical to the current file apart from round 12's change): AxonWebScreen, WebMenu, WebTabCard, WebTabSwitcher, webKindStyle, webUiTypes, axon_page_tools.js, browserOverlayApply.test.py, browserRuntime150.test.mjs.
Merged by hand, line by line: webUiService.ts (factory first, then D56's native bridge, then the preview), mockWebUiService.ts (fields and helpers now protected, toUrl and titleOf exported; D56's native-sync methods kept), BrowserPlugin.java (embed block added; D56's kind and stealth extras kept), apply-android-overlay.sh (copies EmbeddedWeb.java; Gradle retry block kept), main.tsx (one import added; screen-reader lines kept), Composer.tsx (Upload File, any file type).
New change not in round 12: src/App.tsx now mounts AxonWebScreen when Web is open. Before, App.tsx still showed the old BrowserHomeScreen launcher, so the new Web screens were never on screen. That is why a search showed a white page.

MEASURED here: 13 Web test files pass; browserEmbeddedService 10 of 10 and browserWebUiMock 10 of 10 (with a local stand-in for @capacitor/core); overlay apply test OK; guard OK; Java brace and parenthesis balance OK.
NOT MEASURED: Java compile, strict tsc (no React or Capacitor types here), webUi.test.ts (needs React), anything on a phone. The cloud build and your phone decide.

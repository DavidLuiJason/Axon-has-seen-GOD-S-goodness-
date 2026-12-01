# AXON CODE: ANDROID COMPILE AND PHONE STEPS (ACX-19 to ACX-23)

Nothing in this file has been run. The Kotlin sources in `axon-code/android/` have never been compiled. Steps are in order; do not skip ahead.

## A. Compile (cloud, no phone)
1. In the main app's Android build, copy `axon-code/android/` sources into the overlay the repo already uses (`android-overlay/`, applied by `scripts/apply-android-overlay.sh`). Package names must match the ones declared in the Kotlin files.
2. Register `AxonCodeHostPlugin` where the app registers its Capacitor plugins.
3. Add to the manifest only what the plugin needs: a foreground-service declaration (type `dataSync`), the notification permission, and **no** exported component (the security lane in this merge checks exactly that: `src/security/securityLane.ts`).
4. Run the cloud build. Success means the APK builds. It does **not** mean AXON Code works.
5. Run the security lane over the overlay and manifest with a scope file listing only those paths. Fix any "exported without permission" finding.

## B. Phone proof (owner, two phones)
Use `axon-code/docs/DEVICE_PROOF_CHECKLIST.md` as is. Order: Infinix Note 10 first (the weak-floor device), then Infinix Hot 60i. Report each item as DONE, FAILED or NOT TRIED with a screenshot or one line of what you saw. Items: I-01, I-02 and tasks 1 to 10.

## C. Per-tier budgets
`src/resources/tierBudgets.ts` holds estimates only. After tasks 1 to 10 on the Note 10, send the measured numbers (run time, memory warnings, output size where it lagged) so the estimates become measurements. A budget is only called measured when the registry row says so.

## D. What the phone cannot do (decisions D3 and D4)
No language server, no terminal, no npm or pip. These are shown as "Not available on this phone" with the reason, never as a broken button.

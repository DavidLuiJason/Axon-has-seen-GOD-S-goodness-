# AXON WEB: WHAT IS LEFT AND THE PLAN TO FINISH IT

Written by the Director for AXON Web (Claude). Date: 2026-12-01.
Read: AXON_ROADMAP_V21_3.md (all 166 lines) and the repo zip `Axon-has-seen-GOD-S-goodness--main__10___6_.zip` (read only what Web needs: NOW.txt, MERGE_TAG.txt, DIRECTOR_NAP.txt, workstreams/, the Web docs, `src/web`, `src/components/web`, `android-overlay`, tool and brain registries).
I did NOT run any test myself in this turn. Every test number below is BUILDER-REPORTED (from the repo's own notes). Labels follow the roadmap: MEASURED, BUILDER-REPORTED, NOT RUN, HYPOTHESIS, ESTIMATE.

---

## 1. IN ONE PARAGRAPH

AXON Web (the same thing as AXON Browser) is a real browser inside AXON that the owner uses, and that AXON itself can drive like a person under permission rules. The engine logic is largely written and tested in simulation: 130 catalogued browser commands, tab groups, incognito and stealth code, a permission gateway, an AXON own-tab agent. What is NOT done is everything that makes it real: it has never run on a phone, the browser is still a separate full-screen Android screen (the page cannot sit behind AXON's chat box), the screen's bookmarks, history and downloads are not yet connected to real storage, incognito and stealth are switched off, AXON cannot yet use it from chat (nothing registers the `web.*` tools), and the approval panel and "AXON is in control" indicator do not exist. My estimate: **about 45% of the whole of AXON Web is done** (HYPOTHESIS; the earlier 80% figure counted engine code only, and the owner defined Web as engine + screen + brain + phone proof).

---

## 2. LAW CHECK (laws this plan touches; one line each)

| Law | How the plan complies |
|---|---|
| ARCHITECT / PLACEMENT LAW | Whole building designed first (section 5): foundation, then what stands on it. Every item below has layer, dependency, builder, proof. |
| FL1, FL3, FL9 | Top view first; every item belongs to a phase; symptoms are tied to a layer. |
| FL10 | Web must be controllable from chat and AXON must truthfully know what it can do: phase C. |
| FL11 | Each builder prompt carries its own LAW CHECK. |
| FL12 | AXON's Web use goes through the brain stages, never around them (WC2). |
| N2 TRUTH, 7F | Web claims are REPORTED, never VERIFIED until checked; nothing is called LIVE without proof. |
| N3 | Web work never writes AXON's source from inside the app. |
| 7R | Reading is allowed; forms, sign-in, sending, money ASK or HANDOFF; credentials never reach any AI. |
| ROADMAP OWNERSHIP | I do not edit the roadmap. Section 11 is a proposal only. |
| BUILD VERDICT | The cloud log TEXT decides, read from the top; Java has never been compiled in my sandbox. |
| Owner rules about files | I never ask you to hand-edit, paste into or delete repo files. Shared files (NAP, NOW.txt, package.json) come back as whole drop-in files after you upload the current copy. |

---

## 3. WHERE AXON WEB STANDS TODAY (from the repo zip)

| Part | State | Evidence |
|---|---|---|
| 130 browser commands (gateway, controller, matrix) | 93 built, 3 partial, 24 "not applicable on Android WebView" with written reasons, 2 open (QR code, install as app), 8 AXON page commands | `docs/AXON_WEB_COMMAND_STATUS_D204.txt`; BUILDER-REPORTED, never on a phone |
| Tab groups, incognito, stealth (code) | Written and tested in simulation. Stealth = a normal tab with a stealth flag; stealth + incognito together is refused | D204 R4PORT, D56 R3; BUILDER-REPORTED 363 and 399 tests |
| Feature flags | `incognito: false`, `stealth: false`: screens say "coming soon" when you search | `src/web/ui/webFeatureFlags.ts`, read by me |
| Native browser | One separate full-screen `BrowserActivity` (1,390 lines) plus `BrowserPlugin` (144 lines). The embedded version (`EmbeddedWeb.java`, from D204 round 12) is **NOT in this repo** | `android-overlay/.../browser/`, searched by me |
| Web screens (React) | Exist: tab bar, tab switcher, 3-dot menu, find bar, 11 sheets (bookmarks, history, downloads, site controls, share, translate, help and more) | `src/components/web/*`, read by me |
| Link between screen and browser | On Android the screen uses `NativeWebUiService`, which is the in-memory preview service with only open, search, new tab, switch, close, back, forward, reload, stop synchronized. Its own header says bookmarks, history, downloads and outside events are "not yet fully synchronized" | `src/web/ui/nativeWebUiService.ts`, read by me |
| AXON's own browsing tab (agent, page agent JS, owner panel logic) | Logic and tests exist. No screen for the owner panel. Nothing outside `src/web` imports `createAndroidAxonWebHost` or `createAxonWebAgent` | grep by me |
| `web.*` tools in the brain and tool bus | **Not registered.** `AXON_WEB_TOOL_SPECS` is used only by its own test. The catalog entry "Web Search" is `coming-soon`; `actionSchemas.ts` has one `web-search` row | grep by me |
| Phone proof | None. Live-site tests: NOT RUN. Device tiers: NOT MEASURED | `AXON_WEB_DEVICE_AND_LIVE_SITE_TEST_STATUS.md` |
| Workstream board for Web | `workstreams/AXON_WEB.txt` is still the empty placeholder | read by me |
| Owner decisions waiting (from D56) | (1) separate native screen or embedded browser; (2) camera, microphone, location permissions | `AXON_WEB_D56_R3_BOARD_LINES.md` |

What I could not check in this zip and will not guess: whether the three AI Studio Web screen prompts all ran exactly as written (the files exist, so they ran in some form), and how the screens behave on your phone today. Those are in the phone test (phase E).

---

## 4. EVERYTHING THAT IS LEFT

Sizes: S = one small job, M = one prompt, L = several prompts. Builders follow the roadmap: ChatGPT or Grok write engines and tests; AI Studio builds screens; I (Director) design, verify, make merge zips, and build small risky pieces and all hot-file edits.

### Phase A: Foundation (decide and stand on solid ground)

| ID | What | Who | Proof | Depends on | Size |
|---|---|---|---|---|---|
| WA1 | **Owner decision: embedded browser or separate screen.** Your design (chat box, floating button and tab bar floating over the page) only works if the page sits behind AXON's screen. | You decide, I recommend | Written on the board | none | S |
| WA2 | Bring back round 12: `EmbeddedWeb.java` (real WebViews behind the transparent app screen, touch routing, thumbnails, downloads, find, desktop site, PDF, share) and `embeddedWebService.ts`, rebased onto this repo. Needs you to upload `AXON_WEB_D204_ROUND12.zip`. If it is gone, I rebuild it from the design. | Director | Web tests, strict tsc, cloud build read from the top | WA1 | M-L |
| WA3 | Fill `workstreams/AXON_WEB.txt` and my line on the NAP (with the completion estimate, NAP law 8). Whole drop-in files; you upload the current copies first. | Director | NAP test | none | S |
| WA4 | Cloud gate for every Java change (never compiled by me): read the log from the top, fix only what it shows. | Director + cloud | Cloud text | each merge | recurring |

### Phase B: Make the owner's browser real on the phone

| ID | What | Who | Proof | Depends on | Size |
|---|---|---|---|---|---|
| WB1 | Connect the browser's real events to the screen: page title, address, loading, progress, back and forward state, pages that open new tabs or popups, crashes. The screen must show the truth, not the preview model. | ChatGPT (TS + Java), Director verifies | Fake-plugin tests, then phone | WA2 | L |
| WB2 | Real storage behind bookmarks, history, reading list, downloads and site data, so the existing sheets show real data and survive restart. | ChatGPT | Tests, phone | WB1 | M |
| WB3 | Tabs and groups survive app restart; restore session; recently closed; tab suspension; one-live-WebView budget per device tier (weak, mid, strong; roadmap rule 8). | ChatGPT + Director | Tests, phone on tiers | WB1 | M |
| WB4 | Tab cards show a real page picture (thumbnails). | in WA2 / ChatGPT | Phone | WA2 | S |
| WB5 | **Incognito go-live:** separate profile, wiped when closed or when the app is removed; everything normal tabs can do. Then flip the flag. | ChatGPT, Director flips | Isolation test (cookies not shared), phone | WB1, androidx.webkit (already approved) | M |
| WB6 | **Stealth go-live:** persistent separate identity per tab, the same site open twice counts as two visitors; settings toggle for default mode (normal or stealth). Isolation only: no IP, user-agent or fingerprint changes. Then flip the flag. | ChatGPT, Director flips | Two-visitor test, phone | WB5 | M |
| WB7 | Permissions: decide and wire camera, microphone, location (manifest overlay, ask-per-site flow, saved decisions enforced). Today these are blocked by design. | ChatGPT, Director edits overlay script | Tests, phone | Owner decision D2 | M |
| WB8 | Downloads, the Android file picker for uploads, print or save as PDF, share (PDF of the full page, copy link, copy all text): prove on the phone. | ChatGPT | Phone | WA2 | M |
| WB9 | The 2 open commands and 1 partial: QR code for the page (reuse the QR Code Maker engine if it exists, FL14; no second copy), install as app (launcher shortcut), new tabs using the chosen new-tab page. | ChatGPT | Tests | WB1 | S-M |
| WB10 | Security display: certificate errors, safe browsing events, blocked schemes, site info. Per-site security details live in Settings, as you decided. | ChatGPT + AI Studio | Phone on a bad-certificate test site | WB1 | M |
| WB11 | WebView version check: if the phone's WebView lacks multi-profile support, incognito, stealth and AXON's tab are refused honestly (no fake private tab). Prove the message. | ChatGPT | Test + older-WebView phone if you have one | WB5 | S |

### Phase C: AXON drives AXON Web (this is the "AXON controls it" part)

| ID | What | Who | Proof | Depends on | Size |
|---|---|---|---|---|---|
| WC1 | Register `web.search`, `web.open`, `web.read`, `web.snapshot`, `web.click`, `web.type`, `web.select`, `web.scroll`, `web.release` on the tool bus with typed schemas; change the catalog entry from coming-soon; make "what can you do" report the truth (FL10). Includes the 3 test edits N18 says a new tool needs. **Hot files**, so one builder at a time, owner decides order with the tools Director. | Director (hot files) + ChatGPT for engine glue | `engineTruth`, `brainGolden`, `capabilityTruth` | Phase B started | M |
| WC2 | Brain hookup: chat reaches Web through Resolution and Planning; Web results are labelled REPORTED with a SOURCE RECORD (URL, date, publisher, hash); stage 9 Verification checks Web claims; "I could not confirm this" when it cannot. The chat box is the search place. | Brain Directors (D84, D111, D471) with my contract | Golden transcript must not drop | WC1 | L (not my lane to edit) |
| WC3 | Permission broker and Charter rules for Web: reading and searching ALLOWED; forms and sending ASK; payment and sign-in HANDOFF to you; every step logged; credentials never reach any AI. | Brain Directors + me | Known-bad tests (must refuse) | WC2, Charter store | M |
| WC4 | Owner panel screen: waiting approvals (Allow / Deny), "allow more steps", "take over", Stop. | AI Studio (my prompt) | Phone | WC1 | M |
| WC5 | One shared "AXON is in control" indicator, quiet, in AXON's design, the same for Web, Apps, AutoClicker and anything else AXON takes over. Shared with the Apps Director (D47). | AI Studio | Phone | WC4 | S |
| WC6 | AXON's private tab proven on the phone: separate profile, no owner cookies, deleted on release or take-over. | ChatGPT + phone | Phone | WB5 | M |
| WC7 | **Owner decision D3 below:** may AXON also drive your own visible tab, on request, with a visible pointer and a Stop button? Today the design says AXON only uses its own private tab. If yes: a "visible mode" engine job. | Decision first | Phone | WC6 | M |
| WC8 | Later, after phone proof: Web as hands for outside AIs (X20 to X26: web sign-in limits are UNMEASURED, roadmap 7L 13) and for background research (7T; needs a foreground service that survives, UNMEASURED). | Not started; probe jobs only | Probes | WC3 | later |

### Phase D: Screens still missing or to be checked (AI Studio, my prompts, one design check each)

| ID | What |
|---|---|
| WD1 | Check the existing screens against your design list on the phone: no search bar; floating button switches AXON and Web; bar with plus and tab-count box to the left of the floating button; tab switcher sections Normal, Incognito, Stealth, each visibly different; 3-dot menu items; no button clutter. Anything that differs becomes a fix prompt. |
| WD2 | New: owner panel and indicator (WC4, WC5). |
| WD3 | New: Web settings inside Settings (site permissions, security details, default mode normal or stealth, search engine, home page, clear data). The settings commands are already built. |
| WD4 | New: kind picker on new tab and the small badge per tab, only if WD1 shows they are missing. |
| WD5 | When WB5 and WB6 pass, the "coming soon" states for incognito and stealth go away by flipping the flags; no screen change should be needed (that was the design). |

Rule for all AI Studio prompts: DESIGN MATCH, "import the repository from GitHub", keep the element ids and command names in `AXON_WEB_SCREEN_READINESS_D204.txt`, do not change other sizes or buttons, must not lag.

### Phase E: Proof (nothing is called LIVE without it)

| ID | What |
|---|---|
| WE1 | Cloud build after every merge, read from the top of the log. |
| WE2 | A plain-words phone test sheet per phase (what to tap, what you should see, what to send back). |
| WE3 | The live-site matrix, 10 categories (public search, cloud AI sign-in, git hosting, cloud documents and upload, long articles and find, shopping page without payment automation, video and audio, redirects and popups, bad certificate, downloads and print). Each result needs date, exact URL, action, observed result, device and Android version. Simulated sites never count as live. |
| WE4 | Device tiers weak, mid, strong measured: memory, battery, number of tabs, page load. Your phone is one test device, never the design target (rule 8). |
| WE5 | Independent audit (7J): one MD prompt sends Grok or ChatGPT over the zip to run the Web tests and report failures; I rerun anything that matters. Builders' own claims are not evidence. |
| WE6 | Every phone bug becomes a regression test. |
| WE7 | A command counts as done only with: engine, screen, brain schema, chat action and end-to-end proof. I will report "n of m", never a guessed percent, in the board line, plus my estimate as NAP law 8 requires. |

### Phase F: Paper work (small, but it prevents the next Director going wrong)

| ID | What |
|---|---|
| WF1 | NAP note update: AXON Web = AXON Browser; AXON drives it; the Web screens are done by this lane. |
| WF2 | Regenerate `AXON_WEB_COMMAND_STATUS_D204.txt` after each phase. |
| WF3 | Stale Web files (the nested `AXON_WEB_MERGE/` folder with empty modules, old ChatGPT round-2 notes) are logged as cleanup candidates for Stage Z. Nothing is deleted. |
| WF4 | Roadmap fix proposal (section 11). |

---

## 5. THE ORDER (foundation up, a layer starts only when the one below is proven)

1. **A: Decide and rebase** (WA1 to WA4). Everything else stands on the embedded browser.
2. **B: Browser real** (WB1 to WB4 first, then WB5 to WB11). Gate B: the owner's phone shows a real page behind AXON's chat box, real bookmarks and history, tabs survive restart.
3. **C: AXON drives it** (WC1, WC6, WC3, WC2, WC4/5, then WC7). Gate C: from chat, AXON searches and reads a page, asks you before sending anything, hands over sign-in and payment, and shows the indicator.
4. **D: Screens** run beside B and C wherever the engine for them exists.
5. **E: Proof** at every gate, with the live-site matrix and tier measurements at the end.

Why this order: the roadmap's layers say reach (layer 5) needs understanding (layer 3) and the permission broker below it. WC1 to WC3 need the browser real first, otherwise AXON would be proving tools against a preview model. Web work is mostly in its own files, so Plan B (several cards per prompt) fits phases B and D; hot files in phase C stay one at a time.

---

## 6. DECISIONS I NEED FROM YOU (with my recommendation)

| # | Question | Recommendation |
|---|---|---|
| D1 | Embedded browser behind the app screen, or keep the separate full-screen browser? | **Embedded.** Without it the chat box and floating button cannot sit over pages. D204 and D56 reached this independently. |
| D2 | Add camera, microphone and location permissions to the app, asked per site? | **Yes, ask per site**, but keep calls (WebRTC) blocked until the phone proves it. Without them many sites cannot do voice, photos or maps. |
| D3 | Should AXON stay in its own private tab only, or also be allowed to drive your visible tab when you ask, with a visible pointer and a Stop button? | **Both.** Private tab by default; your visible tab only on your request, with the indicator on. You said AXON must control AXON Web like a person; the private tab alone does not let you watch it work. |
| D4 | Stealth for the first version: is "separate saved identity, no IP or fingerprint changes" enough? | **Yes for v1.** You said more details come later. Say so and I will not widen it. |
| D5 | Who goes first on the hot files for WC1 (me or the tools Director D471)? | The tools Director first if his lane is open; I take the Web tool glue right after. |
| D6 | Any dependency beyond `androidx.webkit`? | None needed. If QR needs one, I reuse the QR Code Maker engine instead. |

---

## 7. HOW MUCH WORK (ESTIMATE, HYPOTHESIS until the first batch is measured)

| Kind | Count |
|---|---|
| Director merge packages and verifications | about 10 |
| ChatGPT or Grok builder prompts (many can be batched in Plan B) | about 12 to 14 |
| AI Studio screen prompts | 3 to 4 |
| Owner phone sessions (plain-words sheets) | about 6 |
| Independent audits | 2 |

The honest unknown: the Java parts have never been compiled by anyone but the cloud build, so each Java merge may cost one extra fix round.

---

## 8. WHAT COULD GO WRONG (and the cheap test)

| Risk | Cheap test |
|---|---|
| Embedded WebView does not pass touches to the page or the app screen correctly | Small phone test of touch routing first (it was open in round 12). |
| A phone's WebView is too old for separate profiles | WB11 message test; refuse honestly. |
| Many live WebViews are too heavy on a weak phone | Per-tier tab budget measured in WB3 and WE4. |
| The screen shows preview data and looks "working" | Every sheet must be proven with real data in WB2 before it is called done. |
| Nested `AXON_WEB_MERGE/` folder or stale Web docs confuse the next builder | Ledger entry (WF3); builders are told which files they may open. |
| The Web tools reach the brain without the broker | WC3 known-bad tests must show Web refusing a payment or sign-in step. |

---

## 8b. NOT IN THIS LANE (so nobody assumes it is mine)

The brain stages and Charter store (brain Directors), the tool bus and tool wiring (tools Director), AXON Apps screen reading and AutoClicker (D47), AXON Code, AXON Games, chat-box items outside Web. I only supply what they need from Web and ask for what I need from them.

---

## 9. ROADMAP AND NAP PROPOSALS (I do not edit the roadmap; the owner approves, then a Director with roadmap duty writes it)

1. Roadmap 7R and `docs/AXON_VISION.md` line 39 read Web as network access only. N20 on the NAP already says this is wrong. Proposed wording: "AXON Web is AXON Browser: a real browser the owner uses and AXON drives under the permission broker (reading allowed; forms, sending and money ask; sign-in and payment are handed to the owner)."
2. Roadmap 7R says "native plugins UNPLANNED until a probe job compiles one." The browser plugin has compiled in the cloud (WEB6, WEB7), so that line is stale for Web.
3. NAP: add one line for this lane after WA3.

---

## 10. WHAT I DO FIRST (after you read and say go)

1. Ask you for `AXON_WEB_D204_ROUND12.zip` (WA2) and your answers to D1 to D3.
2. Deliver `workstreams/AXON_WEB.txt` and the NAP line as whole drop-in files (WA3), after you upload the current NAP.
3. Deliver the rebase of round 12 as one merge zip with no wrapper folder, identified as the Web Director's, then read the cloud log from the top.
4. Write the first builder prompt as an MD file (WB1) with the plain-words explanation of what it does and what you do.

**Completion line for the board: about 45% of AXON Web (ESTIMATE). 0 of the 38 items above are SYSTEM-TESTED today.**

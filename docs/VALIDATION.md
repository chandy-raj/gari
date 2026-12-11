# Acceptance evidence

The parity checklist is generated from named tests. A passing browser test establishes the behavior it asserts on its fixture. The following checks need additional evidence before release.

## V2 check boundaries

The V2 results in [the reader workflow notes](V2.md) take precedence over earlier observations. The current side-panel test opens Chrome’s native panel through the keyboard and attaches to the browser-owned document. Other editor tests use the same extension document in a source-bound tab. Neither simulates a real screen reader or an operating-system context menu. The previous D-39 action has moved to Library under the approved privacy revision.

## Local 0.2.0 evidence · 9 December 2026

- On the macOS development host, all 117 Playwright checks passed in the full run with zero flakes, failures or skips. The temporary PocketBase suite passed 26 checks. Earlier runs caught a delayed focus that interrupted consecutive PDF marks. All nine PDF cases across three focused repetitions then passed.
- A final restore hardening change followed the full run. A ten-case check of the rebuilt packages verified the extracted ZIP, native panel, folder exchange, PDF reader, legacy upgrade, protected profile, locking and offline restore. A destination with saved integration settings was rejected without writing a record. This focused check did not repeat every browser or server case.
- All 230 unit tests and 22 companion tests passed. V8 reported 92.82% statements, 87.22% branches, 94.81% functions and 95.35% lines across the expanded core include list in vitest.config.ts. Timed queries on 10,000 rows were sensitive to contention in one run with concurrent coverage workers. Three workers now bound that load. The limits stay at 50 ms for search and 100 ms for opening the panel.
- Type checking, lint, license inventory and seven identity and store-automation fixtures passed. Both ZIP contents matched their build trees and extracted copies. A fresh installation of the locked companion dependencies in a temporary directory passed all 22 tests from the source ZIP. No OS registration or desktop application setup occurred.
- The five packaged build trees passed the static scanner and 18 negative controls. The destination check covered 154 first-party sources, 31 named hosts and 21 negative controls. The policy contained 581 words. This does not establish P-01, P-02, P-03, P-12 or P-14 across every runtime and transport.
- The documentation preview passed automated accessibility, local link, network, CSP and mobile no-script checks on 17 pages. The home, privacy and features pages scored 100 in all four local Lighthouse categories. The other 14 pages were outside this Lighthouse sample.

## Incomplete acceptance checks

- **D-01, D-04, D-31** — The popup and shortcut tests exercise saves. The right-click test verifies menu registration and selection only. Activate the native menu commands in Chromium and Firefox, then check saved fields, queue membership and both search destinations.
- **D-23** — The downloaded PDF passed annotation dictionary checks and PDF.js reimport. Open that file in Acrobat and Preview and check both highlight placement and note text.
- **D-34** — The test checks the draft URL, subject and message body. Verify the actual compose action with a configured mail handler. Sending email is unnecessary.
- **D-46, D-48** — The extension suite primarily runs in Chromium. Firefox has a narrower extension smoke test. Run the full suite on Firefox and Safari and verify the mobile workflows on iOS Safari and Android Firefox and Chrome.

## Scope of passing fixtures

- **D-10 through D-14** use browser-format samples, generated Diigo rows, annotation round trips and sanitized site structures. The 50-site corpus uses jsdom. The separate Chromium mutation test uses one article. The Obsidian check reads actual companion-generated Markdown and applies the supplied CSS to representative callout elements. It does not launch Obsidian.
- **D-20** uses a clipboard stub and a fresh Chromium context. The screenshot shows Chromium’s native text-fragment highlight. Repeated quotes and browser-specific fragment handling need separate coverage.
- **D-21** passed at a simulated device scale factor of two. The test checks the pixel dimensions before and after cropping.
- **D-25** compares the six exported annotation records and the visible library order before creation, after creation, after deletion and after a reload.
- **D-29** measures a warm, indexed query through the first matching DOM mutation. Cold indexing, typical latency across many queries and time to next paint remain unmeasured.
- **D-30** uses synthetic HTML at three search-engine URLs. Check the latest run for pass or failure. A green fixture does not establish compatibility with current live results pages.
- **D-35** verifies generated links. External social sites and account flows were outside the test.
- **D-36** checks RSS 2.0 channel fields, absolute item links, unique permalink identifiers, MIME type and additions and removals for both a tag and a collection.
- **D-38** uses a direct invitation for a viewer and the draft captured from an email-link click for an editor. The recipient joins with the exact invitation from the draft. The test exercises roles without sending mail.
- **D-49** passed signed-in recovery and offline search in desktop Chromium, Firefox and WebKit using a temporary web server. The mobile layout checks use emulated viewport sizes.
- **D-44** exercises an encrypted file exchange between two browser profiles with teacher-issued codes. **D-50** uses two profiles, a temporary loopback service and a concurrent note edit. Physical device sync and live classroom identity services require separate verification.


## Performance

A Chromium check compares the shortcut keydown with first contentful paint in the native target and requires the saved passage to be present. The final full run measured 70.7 ms. Earlier concurrent runs ranged up to 141.4 ms. The panel now defers fetching library-wide suggestions until the reader uses an organization field. A single result does not guarantee sub-100 ms behavior on other machines.

## Pilot

A fresh headless Chromium profile loaded the extracted pilot. On the live example.org page it saved a sample annotation and restored its highlight after reload. English Wikipedia’s Moss page entered Later. With the browser offline, a search found the sample note, tag and highlighted passage in the saved copy. No HTTP requests were observed from an extension page or extension service worker during that run. This observation does not include all possible interactions or certify the deployment. Both websites still receive ordinary page requests.

A screenshot race exposed a default 300 × 150 canvas before the first render. The editor now sets its backing dimensions before painting. The regression check compares against the actual captured image, since native browser controls can change the available height. Three successive runs of the full, cropped and high-density scenarios passed.

## Gari development preview

The acceptance generator requires the exact D-01 through D-50, L-01 through L-31 and P-01 through P-21 identifier sets. Partial cases keep their row pending even when the narrower automated exercise passes. Companion unit tests and static bundle checks are useful additional evidence, outside the browser report.

The browser tests exercise an eight-digit email challenge against a temporary server with outbound mail intercepted. The isolated server can explicitly enable old password fixtures. A separate default-configuration test attempts direct signup without this flag and then verifies the same mailbox through the code route. This does not establish production mail delivery.

Device tests inspect a running profile copy and test passphrase lock after restart and idle timeout. A default browser profile still contains usable device keys. The paired companion must confirm suspension before passphrase setup on a previously synced profile. MCP and other companion reads remain unavailable through restart and browser unlock. The direct SQLite file is separately readable by the operating system user. Native host registration is simulated in automated tests. Native WebAuthn, cross-device theme sync, unassisted installation on other systems and a live mail provider remain outside the verified scope.

The recording proxy refuses connections on the shared Chromium fixture. Separate PWA, local network, installed Firefox and external integration exercises have narrower guards. Third-party tests use synthetic responses and optional hosts pre-granted only in disposable copies. The audited static site serves the interactive sample with no server-side library.


## Annotation and device checks

- V2 measures a saved passage in a Chromium side-panel target opened from the keyboard. The older Linux empty-shell measurements describe the retired in-page sidebar.
- L-04 and L-05 use real pointer drags and CSS zoom. The browser menu test checks registration and dispatch. Native menu clicks remain to be tested.
- L-07 uses a real bundled icon and an offline profile. The sticker tests cover local imports, pack removal, Anki preview, and persistence. Saved icons from earlier versions are also checked.
- L-11 checks web strokes, restored anchoring, both palettes, the sidebar, Markdown, HTML, the PDF viewer and exported PDF dictionaries. L-13 and L-14 cover dual-anchor arrows, custom glyphs and search. Verify visual placement in third-party PDF readers separately.
- Classroom testing decrypts exchanged files and inspects both enrolled profiles. Students and teachers can still type personal information in notes, titles or URLs. These checks establish the structured fields handled by the local file flow.
- P-04 inspects a disposable server as an administrator. A passive database reader lacks the client key. No result covers a compromised client build or operating system.
- P-05 records requests and server output, verifies owner revocation and backdates a real share. Expiration stops future retrieval. Earlier copies remain outside the sender's control.
- P-08 exercises SDK clients against the real local companion with a temporary database and a bridge in place of operating-system host registration. A synthetic profile tests the extension Access log controls.

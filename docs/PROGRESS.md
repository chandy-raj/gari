# Progress

Development preview, 9 December 2026. Checkboxes mark complete milestones. See [acceptance results](PARITY.md), [scope of the evidence](VALIDATION.md), [blockers](BLOCKERS.md) and [owner actions](OWNER_ACTIONS.md).

## V2 preview · 0.2.0

The 0.2.0 evidence records 74 of 102 original requirements. Eleven previously pending requirements gained passing evidence. One formerly counted row, D-39, stays open against its original condition because V2 moved sharing to Library. The 28 remaining rows and unverified V2 obligations still block release.

The new [reader workflows and test limits](V2.md) supersede older references to the injected sidebar, footer settings, immediate Anki sending and page-level group sharing. The build supports native panels, optional dictionary packs, local card previews, scoped agent credentials and encrypted portable backups. A new group key protects future posts after a member leaves. Existing shared copies remain readable. Store submission, live hosted identity, external client certification and reader observations remain open.

## Milestones carried forward

- [ ] 1. Complete recording-proxy coverage remains open. Scaffold, bundled fonts, type checking, lint, browser harness, continuous integration and architecture plan.
- [ ] 2. Chromium highlights, sidebar, notes, tags, collections and search work on the test fixtures. The 50-site anchoring corpus passes. Native menu selection is pending.
- [ ] 3. Three library views, keyboard shortcuts, offline copies, Later, and screenshot markup including 2× pixel density passed. Verify native menu paths for saving and Later.
- [ ] 4. Chromium, Firefox and Safari extension bundles and the PWA build. Firefox passed an installed add-on smoke test. WebKit, Firefox and Chromium passed offline web tests. Native Safari conversion, the full non-Chromium extension suites and physical mobile devices remain open.
- [ ] 5. Import fixtures and four export round trips passed. The 10,000-row Diigo test finished in under a minute. Broader Kindle language, date and live Notebook compatibility need verification.
- [ ] 6. Encrypted offline merge, access rules, device revocation, password sign-in and one-use link tests passed. The local email sink verified numeric-code signup and returning sign-in. External SMTP delivery remains untested. Passkeys, production identity providers and a Docker deployment check remain open.
- [ ] 7. The desktop companion passed eighteen checks, including the MCP client, SQLite, local APIs and integration fixtures. Live desktop host and application validation remains open.
- [ ] 8. The PDF viewer, standard annotation export, outline isolation, ordering and bibliographies passed. Acrobat and Preview interoperability is pending.
- [ ] 9. Signed-in encrypted shares, membership roles, discussion threads, public feeds and following have browser tests. The mail client, signed-out group collaboration, editable collection sharing and optional secret Gist path remain open.
- [ ] 10. Teacher-issued codes, assignment files, rubric, annotations and feedback passed between two profiles. The classroom flow uses local encrypted files. Google classroom identity and deployment review remain open.
- [ ] 11. Coverage, accessibility checks on selected views, a restricted pilot ZIP and store assets are available. Complete the outstanding acceptance rows, full accessibility and performance checks, independent security review, signing and store setup before release.

The restricted Chrome ZIP was extracted into an empty directory and exercised in a new browser profile. The automated handout check covered both allowed site origins, rejected a third origin, persisted notes and tags, retrieved a cached passage offline and exercised the feedback form. No external beta results are included.

## Earlier Gari preview checks

The tested demo runs entirely in a tab. An extracted, two-origin desktop pilot is available for offline testing. The optional email-code server, passphrase app lock, encrypted folder files, scoped local MCP, signature checks, and hosted website have separate verification requirements. Tests for real inbox delivery, native agent installation, third-party providers and the production store listing remain outstanding. The first store audience is unlisted.

## Earlier drawing and privacy update

The restricted pilot includes underlines, boxes, circles, arrows, symbols, sticky notes and offline memory icons. Version 0.3.3 replaces online image search with local study cues and sticker packs. App lock now suspends an existing paired companion. Classroom submissions strip hidden notes, page pins, stickies and unexpected identity fields. See [acceptance results](PARITY.md) for the exact verification status.

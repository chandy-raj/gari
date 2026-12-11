# Changelog

## 0.4.0

- Reorganize the browser right-click menu around bookmarks, article notes, PDFs, screenshots, Read Later and sticky notes.
- Simplify Import & export notes with an export format dropdown and collapsed source list.
- Show backup and folder sync controls in three rows, with details inside each action.
- Align Anki with the other integrations and use right-aligned chevrons for its setup controls.

## 0.3.3 · Private Chrome beta · 10 December 2026

- Review passages in page order under one article heading and open a single offline copy.
- Add several reactions to the same highlight. Keep separate occurrences of a phrase independent.
- Choose six study cues and twelve offline stickers or import a ZIP of PNG, JPEG or WebP files. Online image search has been removed.
- Keep the sticker optional when preparing a card for desktop Anki. Connect MCP clients through the separate companion and grant access by collection.
- Save a picture from the browser menu. If direct access fails, Gari can crop a fully visible picture on the device.
- Return from Settings to your place in the library with Home or Escape. The companion uses the `gari-mcp` launcher.
- Open the panel from the Chrome toolbar to grant screenshot access for the current tab.

## Earlier versions

### 0.3.0 Everyday Chrome preview

- Open the native panel directly from the toolbar. Scan short excerpts and edit one annotation at a time.
- Save on plain HTTP and HTTPS. Recover moved and late passages, keep web app routes distinct and reattach missing passages.
- Browse annotated pages, use compact card menus and filter a plain search. Add links or local PDFs.
- Choose per-site display, move between highlights, and add emoji marks. Existing symbols and saved records stay intact.
- Build the unsigned, local Chrome preview with `npm run build:everyday`. Connected services remain outside this pilot.

### 0.2.0 local preview

- Replaced the page drawer with the browser panel and a dedicated fallback. Added the small selection strip, direct color controls, one-word dictionary and editable Anki drafts.
- Moved preferences to the top gear and private sharing into a reviewed Library action. Added quick organization, reading lenses, Synthesis and attributed group replies.
- Added per-agent grants and revocation, encrypted companion text, an encrypted portable library backup, private link inventory and group key rotation.
- Improved Kindle reconciliation, Readwise and Reader retries, watched-source checks and disabled network access for the two-site pilot’s extension pages.
- Kept the original acceptance requirements and added [V2 verification notes](docs/V2.md). This build is unsigned.

### Earlier preview

- Preserved the previous browser identity, interoperable encryption contexts and import formats. Added verified database migration, encrypted device storage and a scoped companion.
- Added an offline sample, a dark-first reading palette, filters, color meanings, folder synchronization and optional email-code accounts.
- Adopted AGPL-3.0-or-later for the current tree. Older distributions retain their original license.

- Added local annotation capture, offline search, migration, portable exports and a restricted Chrome pilot.
- Added optional encrypted account sync, sharing, companion integrations, PDF annotation, outlines and classroom exchange.
- Track remaining acceptance checks in [Diigo parity](docs/PARITY.md).

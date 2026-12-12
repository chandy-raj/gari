# Store submission kit

Product name **Gari**. Obtain trademark clearance before submission. Use the full build for the release. The restricted pilot has a different permission set and distribution purpose.

## Chrome Web Store

**Visibility** Unlisted. Keep the same item and extension ID for future updates. After approval, share its store URL only with the intended testers. The link is forwardable. No version is submitted automatically from a development branch.

**Reviewer sign-in** Basic highlighting, search and export require no login. A configured server offers an email code on request. Test only with a mailbox the reviewer controls. A separate key protects encrypted sync. The small offline pilot does not include accounts or agent access.

**Name** Gari

**Category** Productivity  
**Short description** Highlight web pages and PDFs, add notes, and search your library offline.

**Long description**

Select a passage to highlight it in one of four colors. Add a note, tag or collection. Search saved text, quotes, notes, and titles even when you’re offline. Recover unlocated highlights in the sidebar. Import Diigo, Kindle, Raindrop and browser bookmarks. Keep portable copies in Markdown, JSON, CSV or HTML. Optional encrypted sync connects a second device. Look up a word with an installed dictionary. Preview cards before sending them to local AnkiConnect. The optional companion connects to MCP clients and Obsidian.

**Assets** [128 px icon](../project/public/icon/128.png), [1280 × 800 selection](assets/selection.png), [annotation](assets/annotation.png), [library](assets/grid-light.png), [dark mode](assets/list-dark.png), [440 × 280 tile](assets/tile-440.png), [1400 × 560 marquee](assets/tile-1400.png). [Listing specifications](https://developer.chrome.com/docs/webstore/cws-dashboard-listing)

**Proposed privacy URL** https://gari.book/privacy.html · Verify HTTPS and the published policy before submission.

**Reviewer test** Open example.org, highlight a sentence, add a test note, reload, and use the toolbar to open Library. Disable the network and search for a word in the note. Re-enable the network and export the item. An account is optional. See the common disclosure and permission copy below.

## Firefox Add-ons

**Name** Gari

**Category** Bookmarks  
**Short description** Annotate articles and search saved passages offline.

**Long description**

Use the selection strip to highlight or start a note. Tag saved passages in the page panel. Read saved text in the library, organize work in collections, and import bookmarks or reader notes. Export your records at any time. Connect a self-hosted account for encrypted synchronization.

**Assets** Use the [96 px icon](../project/public/icon/96.png) and the 1280 × 800 desktop images above after confirming Firefox UI parity. [Mozilla listing guide](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/)

**Reviewer test** Build from the source archive with Node 24. Run `npm ci` and `npm run build:firefox` in `project/`. Load the resulting manifest temporarily. Save a passage and compare after a DOM edit. Review optional data transmission classifications before signing.

## Edge Add-ons

**Name** Gari

**Category** Productivity  
**Short description** Save and search highlighted passages, notes and offline reading copies.

**Long description**

Read without losing the passage you came for. Mark text, add a Markdown note, and search by author, site, tag or collection. Use a reading queue, export your work and choose whether to sync.

**Assets** Use the desktop screenshots and both promotional tiles above.  
**Reviewer test** Use the Chrome workflow in Edge and inspect the extension badge after saving.

## Opera Add-ons

**Name** Gari

**Category** Productivity  
**Short description** Keep highlights and reading notes in a local library.

**Long description**

Select text on an article and choose a muted highlight color. Save notes and searchable copies for later. Organize a reading list, import older annotations, and download your library in open formats.

**Assets** Use the [64 px icon](../project/public/icon/64.png) and desktop captures. Verify current portal dimensions before upload.
**Reviewer test** Load the Chromium build in Opera developer mode. Select a paragraph and use the saved-page sidebar and Library.

## Safari and App Store

**Name** Gari

**Category** Productivity  
**Subtitle** Highlights and reading notes

**Long description**

Highlight passages in Safari and find them again in an offline library. Add notes, organize reading by tag and collection, and export local copies. Connect an account to sync private annotations across devices.

**Reviewer test** Enable the signed Safari extension, grant access to the test page, select a passage and open the sidebar. Verify offline search and account deletion. Native screenshots must come from the converted and signed app. Capture current Mac, iPhone and iPad sizes after device validation. [Apple screenshot sizes](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications)

## Common disclosures and permissions

Supply a verified privacy URL on each listing. Private annotations are local by default. Stored data can include browsing URLs, selected text, titles, page copies, tags, free-form notes, images, screenshots and documents. Optional services process account email, code delivery and encrypted sync records. Enabled Readwise and Reader directions transfer selected content and credentials to Readwise. GitHub stars and repository release checks use the GitHub API. Publishing sends the titles and links the user chooses. Local integrations send user-selected information to the chosen companion. No advertising, telemetry or data sales.

- HTTP and HTTPS site access lets the extension attach highlights when an annotated page loads and open tools beside selected text. It compares the URL against local records.
- Storage keeps preferences, shortcut mappings and brief handoff data.
- Active tab permits a user-initiated visible screenshot.
- Context menus expose the relevant actions for the selection, link, image or page.
- Native messaging connects an explicitly installed local companion.
- Search opens the browser’s default engine when the user requests web search.
- Alarms schedule local annotation checkpoints, selected link checks and enabled integration queues.
- The sidePanel permission opens a browser-owned workspace next to the article in Chrome. It holds the page notes, dictionary and card drafts.
- AnkiConnect uses an optional local connection to 127.0.0.1 port 8765 for deck, model and explicitly confirmed card actions. Dictionary lookups use installed data.
- A Google Search action sends the selection to Google only when the user chooses it.
- Optional HTTPS host access allows the background worker to check selected links without credentials and reach Readwise and GitHub when connected. Sticker packs are processed locally.
- Web-accessible fonts and isolated extension frames support notes, sticky controls, memory images and optional local matches.

Release order is Chrome, Firefox and Edge, then Opera and signed Safari. The first Chrome listing must be created in the developer dashboard. Store API updates require owner credentials and existing item identifiers.

See [store automation](STORE_AUTOMATION.md) for the Chrome, Firefox and Edge update workflow, enabling credentials and explicit limits. Keep all store API credentials unset during the pilot.

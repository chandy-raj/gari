# Gari acceptance tests

74 of 102 requirements verified.

Only completed acceptance tests count. Partial and unrun workflows remain pending.

| ID | Feature | Acceptance | Status | Test |
|---|---|---|---|---|
| D-01 | Bookmark a page with title, description, tags | Save from popup, right-click and shortcut; all three fields stored and shown in library |⏳|e2e/menu.spec.ts|
| D-02 | Private / public per bookmark | Toggle each way; public item appears on the user's public page, private never does (checked signed out) |✅|server/publishing.spec.ts|
| D-03 | Unread flag | Mark unread / read; unread filter shows exactly the unread items |✅|e2e/actions.spec.ts|
| D-04 | Read later | Alt+L, right-click and popup all add to the Later queue; opening and marking read removes it |⏳|e2e/menu.spec.ts|
| D-05 | Lists / collections | Create, rename, nest, reorder, delete; item in several lists at once |✅|e2e/organize.spec.ts|
| D-06 | Tags with filters | Add, rename, merge, delete tags; filter by one tag and by several (AND / OR) returns correct items, never empty when matches exist |✅|e2e/organize.spec.ts|
| D-07 | Load bookmark info automatically | Popup shows existing tags, notes, lists for an already-saved page without a click |✅|e2e/popup.spec.ts|
| D-08 | Cached copy of the page | Saved page opens from library while offline, with its highlights drawn on the copy |✅|e2e/actions.spec.ts|
| D-09 | Offline use | Whole library, search and cached pages work with network disabled |✅|e2e/core.spec.ts|
| D-10 | Import browser bookmarks | Import Chrome, Firefox, Safari bookmarks HTML; folder structure becomes lists |✅|e2e/transfer.spec.ts|
| D-11 | Import from Diigo | 10,000-row Diigo CSV keeps URL, title, description, tags, highlights, sticky notes; counts match |✅|e2e/transfer.spec.ts|
| D-12 | Export | CSV, HTML bookmarks, Markdown, JSON; re-importing an export gives an identical library |✅|e2e/transfer.spec.ts|
| D-13 | Text highlights in 4 colors | Highlight, recolor, remove; survives reload and page edits (anchoring corpus) |✅|e2e/actions.spec.ts|
| D-14 | Highlight colors carry everywhere | Same colors in page, sidebar, library, exports, Obsidian |✅|e2e/colors.spec.ts|
| D-15 | Image highlights | Highlight an image; it shows in the library with a thumbnail |✅|e2e/media.spec.ts|
| D-16 | Sticky note on a highlight | Add, edit in place, delete; Markdown rendered |✅|e2e/actions.spec.ts|
| D-17 | Sticky note on the whole page | Floating note pinned to a page position; survives reload and window resize |✅|e2e/actions.spec.ts|
| D-18 | Show highlights automatically (option) | On: highlights appear on page load. Off: only after a click |✅|e2e/actions.spec.ts|
| D-19 | Annotation list in popup | Popup lists this page's highlights and notes; clicking one scrolls to it |✅|e2e/menu.spec.ts|
| D-20 | Link to a specific highlight | Copy link; opening it in a fresh browser scrolls to and flashes that highlight |✅|e2e/media.spec.ts|
| D-21 | Screenshots with markup | Capture visible area and region (Retina-sharp); add arrow, box, text; saved to the page |✅|e2e/capture.spec.ts|
| D-22 | PDF annotation | Highlight and note in PDFs in the bundled viewer and in local PDF files |✅|e2e/pdf.spec.ts|
| D-23 | Export annotated PDF | Downloaded PDF contains the highlights and notes as standard PDF annotations, readable in Acrobat and Preview |⏳|e2e/pdf.spec.ts|
| L-01 | Dark (true black) is the default theme | Fresh install shows `#000000` background in popup, sidebar, library and reader view, even with the OS set to light; first paint never flashes white |✅|e2e/gari.spec.ts|
| L-02 | Theme switch Dark / Light / System | Each option applies instantly everywhere with no reload, persists after browser restart, and syncs to a second device |⏳|e2e/gari.spec.ts|
| L-03 | Contrast in both themes | axe-core and screenshot checks pass for every view in Dark and Light |⏳|—|
| L-04 | Free-floating stickies | Place a sticky anywhere on a page; drag, resize, recolor, minimize to a dot, restore, delete |✅|e2e/sticky.spec.ts|
| L-05 | Stickies stay put | A sticky pinned to a paragraph follows it after reload, resize, zoom and page edits; if its paragraph is gone, it moves to the sidebar's orphan list |✅|e2e/sticky.spec.ts|
| L-06 | Stickies everywhere | Stickies work on web pages, cached copies, reader view and PDFs; appear in library, search, exports, Obsidian and Anki |⏳|—|
| L-07 | Memory image from the icon set | Pick an icon for a paragraph offline; it shows in the margin and in the library |✅|e2e/memory.spec.ts|
| L-08 | Memory image from open-licensed search | Suggested keywords from the paragraph return public-domain / CC0 images first; chosen image saved locally with license, creator and source link |⏳|e2e/memory.spec.ts|
| L-09 | Memory image from open-source AI | With a generator configured, a paragraph produces a small image in under 30 s; with none configured, the option is hidden, never broken |⏳|—|
| L-10 | Memory images travel | The image appears on the Anki card, in the Obsidian note, in exports and in shared pages, with attribution where the license requires it |⏳|—|
| L-11 | Underline, box, circle | Each mark draws, survives reload and page edits, shows in sidebar and exports, and works in both themes and in PDFs |✅|e2e/marks.spec.ts, e2e/pdf.spec.ts|
| L-12 | Box → Words list | Boxed word gets a definition (offline after first lookup), optional translation, and becomes an Anki vocabulary card in one click |⏳|—|
| L-13 | Arrows | Arrow between two passages on one page, with label; both ends re-anchor after reload; listed as "A → B" |✅|e2e/marks.spec.ts|
| L-14 | Margin symbols and custom symbols | Built-in symbols and a user-made symbol can be placed, filtered and searched by meaning |✅|e2e/marks.spec.ts|
| L-15 | Color key | Give colors meanings; legend shows in sidebar; library filter by meaning returns the right items; key included in exports |✅|e2e/filtered-search.spec.ts, server/sharing.spec.ts|
| L-16 | Lenses | Turn on *Four skills*; questions show in sidebar; annotations tagged by skill; custom lens created and shared to a group |✅|e2e/research.spec.ts, server/portal.spec.ts|
| L-17 | Notes view and Synthesis | Two-column view aligns notes to text; Synthesis saved; printable PDF matches the screen |✅|e2e/research.spec.ts|
| L-18 | Peer responses and Gallery | Reply typed Expand / Deepen / Challenge with a starter; Gallery shows all members on one passage; copying keeps credit |✅|server/portal.spec.ts|
| L-19 | Reflection | Reflection saved with the page and found by search |✅|e2e/style-reflection.spec.ts|
| L-20 | Readwise connect | Valid token connects; invalid token shows one clear line; token never appears in logs, exports or the repo |⏳|e2e/readwise-queue.spec.ts, e2e/readwise.spec.ts|
| L-21 | Send highlights to Readwise | New highlight with note and tag appears in Readwise; editing it updates the same highlight, no duplicate |✅|e2e/readwise-queue.spec.ts|
| L-22 | Import from Readwise | Full import then incremental sync brings in books, articles and Kindle highlights with notes and tags, no duplicates on re-run |✅|e2e/readwise-queue.spec.ts|
| L-23 | Save to Reader | Right-click Save to Reader creates the document with title, tags and note; Read later auto-save works when enabled |⏳|e2e/readwise-queue.spec.ts, e2e/readwise.spec.ts|
| L-24 | Import from Reader | Documents and their highlights import by location; feed excluded unless chosen |✅|e2e/readwise-queue.spec.ts|
| L-25 | Rate limits and offline | With simulated 429s and network loss, the queue waits, retries and finishes with nothing lost or duplicated |✅|e2e/readwise-queue.spec.ts|
| L-26 | Search filters | Each filter alone and combined (`tag:ai -tag:draft color:evidence after:2026-01-01 "exact phrase" OR …`) returns exactly the expected items from a fixture library; autocomplete offers filters and values; saved search pins and reopens |✅|e2e/filtered-search.spec.ts|
| L-27 | Search speed with filters | Any combined query returns in < 50 ms on 10,000 items |✅|e2e/filtered-search.spec.ts|
| L-28 | GitHub stars source | With a mocked GitHub API, stars import with language and topic tags, descriptions as notes; daily re-sync adds new stars and never duplicates; removing the source keeps or deletes items as the user chooses |✅|e2e/github-watch.spec.ts, e2e/readwise.spec.ts|
| L-29 | Watch for changes | A fixture page changed between checks appears in the digest with a correct diff; affected highlights are flagged and re-anchor or keep-old-copy both work; a new release on a watched repo appears |✅|e2e/github-watch.spec.ts, e2e/readwise.spec.ts|
| L-30 | Custom CSS | Custom CSS changes Gari views only, never a website; remote `url()` and `@import` are blocked; reset restores the theme; works in Dark and Light |✅|e2e/style-reflection.spec.ts|
| L-31 | Published lists | Published collection renders in Gari's design for a signed-out visitor, with permalink, valid RSS / Atom and working embed; private notes absent unless ticked; unpublish returns 404 within a minute |✅|server/publishing.spec.ts|
| D-24 | Outliner | Create outline; drag pages, highlights and notes in; nest, reorder, add headings and free text |✅|e2e/outline.spec.ts|
| D-25 | Outliner is optional | Creating or deleting an outline never changes or reorders the library (Diigo forced this and lost data) |✅|e2e/outline.spec.ts|
| D-26 | Outline export | Markdown, Obsidian, Google Docs-ready text, HTML; order and nesting preserved |✅|e2e/outline.spec.ts|
| D-27 | Annotated bibliography | Export a list or outline as a bibliography (APA, MLA, Chicago) with each item's notes |✅|e2e/outline.spec.ts|
| D-28 | Full-text library search | Finds text inside highlights, notes, titles, URLs, tags and cached page text |✅|e2e/actions.spec.ts|
| D-29 | Search from the extension | Popup search box returns results in < 50 ms on 10,000 items |✅|e2e/popup.spec.ts|
| D-30 | Library results beside web search (option) | On Google, Bing, DuckDuckGo results pages, a small panel shows matching library items; off by default toggle works |✅|e2e/websearch.spec.ts|
| D-31 | Right-click search | Select text → Search Gari, and Search Gari + web |⏳|e2e/menu.spec.ts|
| D-32 | Share a page with annotations | Share link opens for a signed-out user and shows the page with highlights and notes |✅|server/sharing.spec.ts|
| D-33 | Share one item or a whole list | Share link for a single item and for a list; recipient sees only what was shared |✅|server/sharing.spec.ts|
| D-34 | Share by email | Opens the user's mail client with title, link and their highlights |⏳|e2e/share.spec.ts|
| D-35 | Share to social | Share to X, Bluesky, Mastodon, LinkedIn, Threads using share links (no paid APIs) |✅|e2e/share.spec.ts|
| D-36 | RSS feed | Public lists and tags have an RSS feed that validates and updates on change |✅|server/publishing.spec.ts|
| D-37 | Permalink and embed widget | Public list has a stable permalink and an embed snippet that renders on a test page |✅|server/publishing.spec.ts|
| D-38 | Groups with a shared library | Create group, invite by link and email, roles owner / editor / viewer enforced |✅|server/sharing.spec.ts|
| D-39 | Send an annotation to a group | From the page, post a highlight or note to a chosen group; members see it on that page |⏳ V2 replaces page sharing with Library preview|server/portal.spec.ts|
| D-40 | Group comments | Threaded comments under shared items and highlights; notifications to members |✅|server/portal.spec.ts|
| D-41 | Group discussions | Topic threads not tied to a page |✅|server/sharing.spec.ts|
| D-42 | Follow people | Follow a user; their new public items appear in a "Following" feed |✅|server/publishing.spec.ts|
| D-43 | My Library / My Network / My Groups | Three clear areas in the library navigation |✅|server/portal.spec.ts|
| D-44 | Educator accounts | Teacher creates class, adds students without student email, sees their annotations, leaves feedback |✅|e2e/classroom.spec.ts|
| D-45 | Image collections (albums) | Save images into an image-only collection shown as a grid |✅|e2e/media.spec.ts|
| D-46 | Extensions for every browser | Chromium, Firefox, Safari builds pass the full e2e suite |⏳|e2e/firefox.spec.ts|
| D-47 | Bookmarklet | Works in a browser with no extension: save, highlight, note |✅|e2e/bookmarklet.spec.ts|
| D-48 | Mobile | iOS Safari extension, Firefox Android, PWA library: highlight, note, search, read later |⏳|e2e/web.spec.ts|
| D-49 | Web library | Library usable in any browser when signed in, including on a computer without the extension |✅|server/portal.spec.ts|
| D-50 | Sync across devices | Edit on device A offline, edit on device B, reconnect both: both edits present, nothing lost |✅|server/sync.spec.ts|
| P-01 | Nothing leaves the device when signed out | Run the full e2e suite signed out behind a recording proxy: zero outbound requests except user-triggered allowlisted ones |⏳|—|
| P-02 | Only allowlisted hosts, ever | Recording proxy across the whole e2e suite fails the build on any request to a host not on the allowlist |⏳|—|
| P-03 | No page text leaves the device | Proxy scans every outbound body and URL for page text, notes and titles; study stickers and dictionaries work locally |⏳|—|
| P-04 | Server sees only ciphertext | Inspect the database after sync: no readable URL, title, tag, note or image; a server admin account cannot decrypt anything |✅|server/privacy.spec.ts|
| P-05 | Share links don't leak keys | Server logs and requests never contain the URL fragment; revoked and expired links stop working |✅|server/privacy.spec.ts|
| P-06 | Sensitive sites and private windows | Gari does not inject on the default excluded sites or in private windows until enabled |⏳|e2e/privacy.spec.ts|
| P-07 | No form data captured | Pages with filled forms and password fields: snapshots and annotations contain none of the values; tokens stripped from saved URLs |✅|e2e/privacy.spec.ts|
| P-08 | MCP is local and scoped | MCP refuses connections from other hosts and without the token; write tools blocked until enabled; private items never returned; every call appears in the Access log |✅|e2e/companion-privacy.spec.ts|
| P-09 | Group key rotation | A removed member cannot decrypt anything added after removal |✅|server/rotation.spec.ts|
| P-10 | App lock | With lock on, the IndexedDB contents are encrypted and unreadable without the passphrase or biometric |✅|e2e/vault-lock.spec.ts|
| P-11 | Export and delete | Export contains everything; delete removes local and server data, and sign-in afterward finds nothing |⏳|e2e/portable-backup.spec.ts|
| P-12 | No trackers or remote code | Bundle scan finds no analytics or tracking SDKs, no `eval`, no remote script loading; CSP violations fail the test |⏳|e2e/privacy-bundle.spec.ts|
| P-13 | Educator data minimal | Class creation and use store no student email, birthdate or location |✅|e2e/classroom.spec.ts|
| P-14 | Policy matches code | Every data flow listed in the privacy policy has a test; any new outbound host without a policy entry fails CI |⏳|—|
| P-15 | No account by default | Fresh install through a full week of simulated use never shows a sign-in prompt and never contacts a sync server or relay |✅|e2e/privacy.spec.ts|
| P-16 | Websites can't read your notes | A hostile test page running scripts in the main world tries to read the DOM, shadow roots, attributes, messages and globals: it finds no note text, tag, sticky, library data or highlight IDs |✅|e2e/privacy.spec.ts|
| P-17 | Local data encrypted at rest | Copy the browser profile while Gari is running: IndexedDB, cache and files contain no readable note, URL, title, tag or image |✅|e2e/vault-profile.spec.ts|
| P-18 | App lock | Locked or idle-locked, popup, sidebar, search and MCP return nothing until unlocked by biometrics or passkey |⏳|—|
| P-19 | Anonymous passkey account | Account creation succeeds with no email; the server database row contains only random ID, public passkey data and ciphertext; no password or key ever reaches the server (OPAQUE fallback checked) |⏳|—|
| P-20 | Device pairing and folder sync | Two devices sync via QR pairing and via a shared folder with Gari's server blocked; the relay and the folder contain only ciphertext |⏳|e2e/folder-sync.spec.ts|
| P-21 | Server metadata minimal | After a day of traffic, server storage and logs contain no IP address, no exact timestamps and no unpadded record sizes |⏳|—|

# Migration

Open **Library → Settings → Import & export**. Choose files or drop them on the import controls. The status shows verified bookmark and highlight counts, extra notes, updates and duplicates. Open the **issue count** for rejected rows and unresolved conflicts. Keep the originals until you have checked a sample in **All saves** and **Highlights**.

## Diigo

1. In Diigo, use **Tools → Export → CSV**. Keep the URL, Title, Description, Tags, Highlights and Sticky notes columns.
2. Import the CSV. The importer splits newline, double-pipe, HTML line break and JSON-array cells. It pairs notes and highlights by position and preserves additional notes on the page. Check multiline excerpts when the same separator also appears within one excerpt.
3. Visit saved pages to locate the imported quotes. Ambiguous matches remain available in the sidebar. Diigo bookmarks HTML and RDF/XML are also supported.
4. Drop original PDFs onto the import controls. Gari matches the filename against a bookmark URL, then the title. Ambiguous matches stay unattached. Renaming the local file to the URL filename can resolve a conflict. Original bytes, including PDF annotations, stay in a local attachment store.

## Raindrop and browser bookmarks

Choose CSV or exported bookmarks HTML. The CSV adapter reads folder paths, tags, excerpts, notes and highlights. Browser HTML imports use nested folder headings as collection paths. Imported bookmark-only records appear in **All saves**.

## Kindle

- Import **My Clippings.txt** directly. The adapter identifies location ranges separately from dates. It retains original metadata, uses the import date when a timestamp cannot be parsed, and flags an unterminated final clipping. A clipping with no closing separator keeps its available text. Re-importing the complete passage expands it in place when the book and location match uniquely. Gari reads localized month names, year-first East Asian dates, fullwidth numerals and several other numeral systems. For a timestamp with no time zone it stores the displayed clock fields as UTC. It reports incomplete or ambiguous dates such as 01/02/2024 instead of guessing the day. The note vocabulary covers common locales. Inspect unfamiliar labels and missing location numbers manually.
- Import an exported notebook HTML or CSV file. An ASIN, when present, identifies the book for deep links. A title-only link depends on the installed reader. Notebook HTML may include a small embedded PNG, JPEG or WebP cover. Gari ignores remote cover URLs.
- In your signed-in Kindle Notebook tab, open the book, load its annotations, and select **Kindle** from the Gari popup. Repeat for each book and to add newly loaded annotations. This captures the current document. Check counts if Amazon changes its page structure. The import adds new locations and skips identical entries. When exactly one saved and one incoming entry share a book and location, changed Notebook excerpts and notes update in place. Tags, color and privacy stay local. If a local text edit conflicts, the local version stays and the import reports the location for review. Missing text never deletes a note or removes an entry. Keep both sources for manual review when a location is missing, reused, or shared by several excerpts. A different ASIN or changed title can identify a separate book. No background sign-in or polling is involved.

## Other sources

- Hypothesis JSON and W3C Web Annotation JSON or JSON-LD.
- Pocket HTML, Readwise CSV, Apple Books CSV with Book Title and Selected Text columns, and Google Play Books notes exported from Drive as HTML.
- KoboReader.sqlite from the device, read locally in query-only mode.
- RSS, Atom, and plain text with one HTTP or HTTPS URL per line.

## Backup and restore

Use **Settings → Import & export → Export**. JSON stores W3C annotations and the original record. CSV, Markdown and bookmarks HTML carry an extra copy of the record to preserve IDs, notes, colors and anchors on re-import. Keep the exported file intact for full-fidelity restoration. Separately preserve PDF files, outlines, classroom data and integration settings. Exports contain private source URLs, notes and offline text. Share only files that you intend recipients to read.

## Bookmarklet

Open the web library and drag **Settings → Import & export → Bookmarklet → Save to Gari** to the bookmarks bar. Select text on a page and activate the bookmark. Review the preview, add a note if desired, and choose **Save**. With no selection, the page goes into **All saves**. The preview drops the source query and fragment and uses a temporary fragment on the library URL. Some sites restrict bookmarklets or popups.


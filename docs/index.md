# Gari

Save a passage, add a note, and find it offline.

[Development build and setup](https://gari.book/source.html) · [Migration](MIGRATION.md) · [Companion](COMPANION.md) · [Classroom](CLASSROOM.md) · [Privacy](privacy.md)

## Annotate

Select text and click a color. Use Highlight + Sticky Note to write beside the article. Add tags and a collection in the editor. Type a new name and press Enter to create it. Press Alt+S for this page’s annotations. On a Mac, use Option instead of Alt. A missing passage stays in the sidebar. Save a whole page with Alt+B or put it in Later with Alt+L. Alt-click a supported image to keep a thumbnail.

## Search and recover

Use **?** in Search to see filters. Try `tag:ai -tag:draft color:evidence "exact phrase"`. Set meanings under **Filters → Color key**. Choose **Pin search** to reopen a query from the library sidebar.

Open the extension and choose Library. Search includes quotes, notes, titles, tags and offline text. Choose All saves for bookmarks. The gear opens Settings. Choose Import & export for local files. Choose Backups & sync to restore missing annotations from a checkpoint or download an encrypted library backup. Use a new, empty profile to restore that backup. A backup in the browser profile is lost if you remove the profile. Export important data separately.

## Understand and study

Select one word and choose Dictionary. The two starter glossaries cover only a few example words. Import a local pack under Settings → Dictionaries, review the source and license, then install it. Lookups stay local. Choose Save to Words to keep a definition. Choose Anki to prepare a card. Only Add to Anki sends it to AnkiConnect in the full desktop extension.

## Share

Select items in Library and choose Share. Review the fields and destination before confirming. Notes start excluded. Mark an item Always private to exclude it from sharing and agent grants. Anyone with a complete share link can forward it. Revoking access cannot erase someone else’s copy.

## Reading styles

Under **Settings → Appearance**, enter a style and choose **Apply style**. **Reset style** restores the current theme. These styles affect the library and sidebar only.

For larger quotations, use

```css
blockquote { font-size: 20px; line-height: 1.8; }
```

For roomier offline copies, use

```css
.snapshot { padding: 24px; word-spacing: 2px; }
```

## Report a problem

Open Settings → About → Report and review the diagnostic summary. Keep private pages and personal details out of the issue. Use [Discussions](https://gari.book/help.html) for questions.

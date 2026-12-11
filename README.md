# Gari

Gari (ಗರಿ, Kannada for feather) is a Chrome extension for highlighting web pages and PDFs, taking notes and finding them again.

**Gari 0.4.0 is available as a GitHub prerelease.** See the [release notes and Chrome download](https://github.com/chandy-raj/gari/releases/tag/gari-0.4.0-beta).

![Three passages highlighted in an article, with a question saved beside the third passage in Gari’s side panel](docs/assets/annotation.png)

## While you read

- [Select a passage](docs/assets/selection.png) to highlight it, add a note or mark something you want to come back to.
- Use the side panel to review the highlights on that page, add tags or group them into collections.
- When you revisit the page, Gari looks for the passages you saved and highlights the ones it can still find.

## When you come back

- Gari groups highlights from the same page in the order they appear, so you can read them together.
- Search by a phrase you remember, a note you wrote or a tag you added, or [browse your library by card](docs/assets/grid-light.png).
- If you have an [offline copy](docs/assets/offline-reader.png), you can read the passages in context even when the page changes.

![Gari’s library groups three highlights, a note and two reactions under the article they came from](docs/assets/list-dark.png)

## If you’re studying

- Add a [sticker](docs/assets/study-stickers.png) to mark a definition, formula or question you want to review before an exam.
- Turn a passage into an [Anki card](docs/assets/anki-card.png), edit the question and answer, then send it to the deck you choose using AnkiConnect.

## Where your notes go

- Gari saves your notes and highlights in your browser profile by default, so you can use it without an account.
- You choose what to share or sync, and you can export your notes as Markdown, CSV, JSON or HTML.

## Installing the extension

- If you already use Gari, save an encrypted backup under **Settings → Backups & sync** before changing the installation.
- To try the Chrome build, download and extract the ZIP from the prerelease. Choose the extracted folder that contains `manifest.json` when loading it in Chrome.
- To build from source with Node.js 24, run `npm ci` and `npm run build` from the root of this repository.
- Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the extracted folder or `.output/chrome-mv3`, then refresh the tabs you want to annotate.
- Keep the extension in the same folder when updating it because Chrome can assign a different ID and library if the path changes.
- For a local PDF, choose **Add → Upload document** in Gari and keep a copy of the original file.

## Settings in 0.4.0

- Export from the library using a format dropdown. [Import & export notes](docs/assets/03-import-and-export.png)
- Open backup history, restore an encrypted file or manage folder sync. [Backups & sync](docs/assets/04-backups-and-sync.png)
- Expand Anki to test its connection or choose a deck. [Integrations](docs/assets/05-integrations.png)

## Setup and testing

- The [Anki guide](docs/ANKI.md) covers AnkiConnect, deck selection and sending a card after you’ve reviewed it.
- The [companion guide](docs/COMPANION.md) explains how to pair an MCP client, limit access to collections and revoke a connection.
- See the [privacy notice](docs/CHROME-PRIVACY.md) and [storage guide](docs/LOCAL_STORAGE.md) for what stays on the device and what each connection can access.
- For checks and other browser builds, see the [development guide](docs/DEVELOPMENT.md) and [verification results](docs/PARITY.md).

## Distribution

- Gari is distributed under the [GNU Affero General Public License v3.0 or later](LICENSE). See the [earlier license notice](docs/LEGACY_LICENSE.txt) and [third-party notices](THIRD_PARTY_NOTICES.md) for the terms that apply to those materials.

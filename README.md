# Gari

Gari (ಗರಿ, Kannada for feather) is a Chrome extension for highlighting web pages and PDFs, taking notes and finding them again.

[Download the Chrome beta](https://github.com/chandy-raj/gari/releases/tag/gari-0.4.0-beta) · [How to use Gari](docs/index.md) · [What changed](docs/CHANGELOG.md) · [Privacy policy](docs/CHROME-PRIVACY.md)

![Three passages highlighted in an article, with a question saved beside the third passage in Gari’s side panel](docs/assets/annotation.png)

## Get started

1. Download `Gari-0.4.0.zip` from the [Chrome beta’s Assets section](https://github.com/chandy-raj/gari/releases/tag/gari-0.4.0-beta) and unzip it.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the **Gari-0.4.0 folder** created when you unzipped the download.
4. Open or refresh a web page, then select some text to highlight it.

If you already use Gari, export an encrypted backup before updating. Keep the same unpacked folder path to preserve your extension identity.

## What you can do

- Highlight passages and add notes in the [side panel](docs/assets/annotation.png). Gari groups highlights from the same page in reading order.
- Search your library by phrase, note, or tag, and return to [offline copies](docs/assets/offline-reader.png) when available.
- Annotate a local PDF through **Add → Upload document**. Keep a copy of the original file.
- [Export notes](docs/assets/03-import-and-export.png) as Markdown, CSV, JSON, or HTML. Manage encrypted backups in [Backups & sync](docs/assets/04-backups-and-sync.png).
- Mark passages with [study stickers](docs/assets/study-stickers.png) or turn them into [Anki cards](docs/ANKI.md). See the [companion guide](docs/COMPANION.md) for integrations with desktop tools.

Gari saves notes and highlights in your browser profile by default and works without an account. [Privacy policy](docs/CHROME-PRIVACY.md)

## For contributors

- Start with the [development guide](docs/DEVELOPMENT.md) to build from source and run checks in [project/](project/).
- Read the [architecture](docs/ARCHITECTURE.md) and [contribution guidelines](.github/CONTRIBUTING.md) before sending a change.
- Use the [security policy](.github/SECURITY.md) to report vulnerabilities privately.

## License

Gari is distributed under the [GNU Affero General Public License v3.0 or later](LICENSE). [Third-party notices](docs/legal/THIRD_PARTY_NOTICES.md) · [Citation](docs/CITATION.cff)

# Architecture

WXT packages Manifest V3 entrypoints. The content script observes selections, paints CSS Highlights and sends page-scoped requests to the background worker. The annotation editor runs in an extension-origin frame inside a shadow root. An expiring grant authorizes a private MessageChannel. The library and popup use the extension’s Dexie database. A separately installed web library has its own origin and storage.

## Data flow

1. Capture a quote, nearby text, UTF-16 offsets and a relative XPath. Match the exact quote and surrounding context after edits. Ambiguous positions require corroboration. Missing anchors stay visible.
2. Store each record under a stable ID. Use Dexie transactions for grouped mutations. The library builds a MiniSearch index and renders bounded result sets. Separate stores hold PDF bytes, research outlines, classroom material and checkpoints.
3. Portable formats preserve record IDs. Adapters collect rejected rows and conflicts. Importing an unchanged record again keeps the original.
4. An unlocked account session reconciles local edits against a Yjs journal and sends authenticated ciphertext to PocketBase. The [threat model](docs/THREAT_MODEL.md) describes retained data and trust boundaries.
5. The optional companion exchanges length-framed JSON with the extension. SQLite backs stdio MCP, optional loopback transports, Obsidian and Anki. See [companion protocols](docs/COMPANION.md).

## Maintenance

Keep old data readable through explicit Dexie upgrades and migration fixtures. Never publish a test database, vault key, personal export, web session or screenshot from a real library. The Playwright corpus uses synthetic reading material. Site fixtures retain sanitized DOM structure and generated text. Rebuild those fixtures with `node scripts/corpus.mjs` only when refreshing the corpus deliberately.

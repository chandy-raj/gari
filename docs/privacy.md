# Gari privacy

Development preview · 9 December 2026

## What stays here

Use Gari without an account. The restricted pilot runs on example.org and en.wikipedia.org. Everyday disables private windows and connected services. Private windows and known sensitive domains are off by default. Exclude other sites in Settings. Sites may detect highlights or drawing controls.

Saves may include URLs, titles, nearby text, page copies, notes, images, PDFs and tags. Text capture skips forms and strips known tracking and credential parameters. Check screenshots and exports for sensitive information.

Gari encrypts library records, documents and checkpoints with browser-held keys. Anyone controlling your browser profile could read them. Settings, downloads and older backups can reveal information. Dictionary lookups run locally. The website demo forgets notes on reload. Its host sees ordinary web requests.

## What you choose to send

- Always private blocks new sharing, watches and companion sync. Earlier copies may remain. Personal backups and encrypted sync can include them. Folder sync writes encrypted changes to your folder. Its provider sees timing and file sizes.
- Account sign-in sends your email to your PocketBase server and mail provider. Optional Google, GitHub or Apple login contacts that provider. Operators see identifiers, membership and sign-in data, and may see IP addresses, timing and sizes. Library text and metadata are encrypted before sync. Page copies and attachments stay local during ordinary sync. Email alone cannot recover your sync key.
- Anyone with a complete encrypted link can read the snapshot. Links default to seven days. Copies may survive revocation. Groups see posts. Public lists, feeds and embeds expose published fields. Drafts open email, twitter.com, bsky.app, mastodon.social, threads.net or linkedin.com with selected content.
- Google or your search provider receives chosen searches. Optional matches on Google, Bing and DuckDuckGo run locally. Link checks contact watched addresses without cookies or referrers. Sticker packs are imported locally. Attached stickers travel with annotations when included in a transfer.
- Enabled Readwise and Reader features send tokens and selected transfers to readwise.io. Stars and release checks contact api.github.com. Issue reports open on github.com. Source links, book links, stores and support links (buymeacoffee.com or ko-fi.com) open their respective sites. Sites can see your IP address.
- AnkiConnect receives local requests at 127.0.0.1 and confirmed cards. Obsidian and classroom files carry selected material. The companion can receive local webhooks.

- Annotate PDF can download a document from an HTTPS site you already allowed, without cookies. Gari stores the PDF locally.

## Agent access

The optional desktop companion copies eligible quotes, notes, tags, sources and collection paths to a separate local database when you sync. Snapshots and attachments stay out. Sync again after changes. The pilot and web library omit the companion.

Agents start without grants. Under Settings → Integrations → Companion, choose collections, review or clear the log, rotate credentials and revoke access. Logs retain time, client label, operation, count and denials. Agents may forward results to their providers. Revocation cannot recall copies.

The companion encrypts annotation bodies. Identifiers, permissions and logs remain visible. Its key sits beside the database. Anyone controlling your OS account could read both. App lock pauses the connected companion. Resuming requires disabling app lock and syncing again.

## Your controls

Use Settings to export, manage backups or request account deletion. Server backup retention depends on the operator. Removing Gari clears that local extension store. Clean up web storage, companion files, exports and synced folders separately.

Gari includes no analytics or ads and does not sell saves or train AI on them. [Report security issues privately](security.html) using synthetic examples.

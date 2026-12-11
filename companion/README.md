# gari-mcp

For a prebuilt V3 download, see START-HERE.txt in Gari-V3-Companion. Its setup.mjs registers one extension ID, copies the bundled CLI and can create a local launcher per paired client. The source workflow below uses a separate database unless you set GARI_DB.

Run the optional local companion with Node.js 24 or newer. From this folder, build and verify it with the following commands.

```sh
npm ci
npm test
```

Register the Native Messaging host for this extension ID. In the full extension, open Settings → Integrations → Companion. Sync, open Agent access and Access log and pair each agent separately. Store the token in a local secret manager. Supply it as GARI_TOKEN to the client process running `node dist/cli.js`. New agents start with no collections. Private items stay excluded. Each named agent needs an explicit write grant and the launch flag `--write` to create annotations.

Use `--http` for Streamable HTTP at `127.0.0.1:7342/mcp`, REST at `/annotations` and the incoming webhook at `/webhook`. Set GARI_DB to choose the SQLite file. The CLI encrypts annotation bodies with a key kept beside the database. Keep both files secure. Identifiers, permission data and logs remain readable. See the repository’s `docs/COMPANION.md` for client configurations, token rotation, updates and recovery.

## Using app lock

App lock and companion access are mutually exclusive. If you have synced this browser profile, keep the original companion available when enabling **Settings → Privacy & security → App lock**. Gari asks the native host to suspend access before it changes the browser’s encryption keys. An unreachable, outdated or mismatched mirror blocks activation. A fresh installation that has never synced can enable app lock without contacting a companion.

The suspension survives closing the browser, restarting the companion and reopening the library with a passphrase. Existing and new MCP connections, HTTP reads, webhook writes, exports and token pairing are blocked. To resume, disable app lock with your passphrase and choose **Companion → Sync and resume**. This refreshes privacy changes before restoring the paired token and the same collection scope. If a sync or key rotation is interrupted, reconnect the original companion and retry. A lost browser vault also loses the secret needed to resume a suspended mirror.

The browser stores a random resume secret in its encrypted vault. Native messaging passes that secret directly to the allowlisted companion. SQLite keeps its digest and the suspension state. No website receives the secret. Keep the native host and all running clients updated. On first upgrade from a version without mirror IDs, reconnect the original database. Gari can check the existing sync cursor but cannot identify detached copies. A suspension protects the companion’s interfaces. It cannot protect against someone who can access both the mirror and key, or recall earlier exports, backups or delivered results. Keep those files and the OS account protected.

To match the extension's four colors in Obsidian, copy [gari-callouts.css](gari-callouts.css) into your vault’s `.obsidian/snippets/` folder and enable it under **Settings → Appearance → CSS snippets**.

Free and open source (AGPL-3.0). Want to sell or host a closed version? Ask for a commercial license.

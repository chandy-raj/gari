# Local companion

The full desktop extension works without this optional helper. Installing Chrome or Gari does not install a program, pair an agent or share a collection. The restricted pilot and web library have no native connection. Each tester installs their own local copy. The V3 Connected download includes an optional bundled local setup script for macOS and Linux. No registry package has been published.

## Using the V3 bundle

Extract Gari-V3-Companion.zip. In **Settings → Integrations → Companion → Client setup**, copy the command containing this installation’s extension ID. Run it in the extracted folder with Node 24 or newer. Click **Check connection**, then **Sync**. Expand **Agent access and Access log**, pair a new client and enter its token at the installer’s hidden prompt.

```sh
node setup.mjs --chrome-id YOUR_EXTENSION_ID
node setup.mjs --client research --chrome-id YOUR_EXTENSION_ID
```

Use the printed launcher command with your local MCP client. Read START-HERE.txt for credential rotation, opt-in writes and removal. Registration, the local mirror, and owner-only credentials belong to the OS user. Chrome profiles sharing an extension ID on that account can reach the same host. Keep one profile for this host. Disconnect existing agents before replacing a host registration. This bundle uses a database per extension ID. The source installation below uses a different location by default. If you already have a mirror, preserve the original unless you have arranged migration.

## Build and pair from source

Using Node.js 24 or newer, run these commands in the repository. They build the local CLI and exercise the SDK with synthetic records and temporary databases.

```sh
cd project/companion
npm ci
npm test
```

1. [Register the browser host](#connect-a-browser). Keep the built folder in place.
2. In the full extension, open **Settings → Integrations → Companion → MCP agents**. Choose **Sync** to copy changes to this computer. Use **Check connection** to check the host, pairing count and last successful mirror sync.
3. Enter a short, non-sensitive label and choose **Pair agent**. Save the token in the client's local secret manager. The extension shows it once for up to a minute. Closing the section or switching tabs hides it. Clear the clipboard if you used Copy token. Losing it requires rotation.
4. The new agent begins with no collections and no write permission. Choose **Test read access** to see the local count. Select exact collection paths and choose **Save permissions**, then test again. A parent path does not authorize descendants. Public sharing never grants access. An authorized client may pass retrieved content to its provider.
5. Connect the client below. Ask it to list tags, inspect **Refresh log**, and check the client label, operation, item count and time. **Test read access** checks the mirror’s current grant. The separate client request verifies the transport.
6. For creation, explicitly grant **Allow this agent to create annotations**, save and restart its process with `--write`. Removing write permission takes effect on existing sessions. The tool may remain listed until restart. Writes outside the selected paths fail.

Each named agent has a different random credential. Rotation invalidates the previous token while keeping its scope. **Revoke → Confirm** removes one agent. **Disconnect all agents → Confirm** removes all named and legacy credentials and grants for this mirror. Neither operation deletes library records or recalls previously returned material. Cancelling leaves access unchanged. A disconnected host must be reconnected to record a revocation. Stop its processes if it is unreachable.

## Connect an MCP client

Supply the paired token as `GARI_TOKEN` in the child process environment through a local secret manager. Never put it in a URL, a CLI argument, a checked-in config or a screenshot. The companion stores a SHA-256 digest. Native Messaging relies on the browser's extension allowlist. A process controlling the OS account can access local files and is outside the protection of this boundary.

If a client filters environment variables, this optional Bash launcher reads an owner-only token file. Run from the companion folder in Bash. Choose a different label for each client. The secret is entered without echo. Anyone who can run this launcher as you can use the grant.

```bash
umask 077
client=research
mkdir -p "$HOME/.gari/clients"
read -rsp "Paired token for $client: " paired
printf '\n'
printf '%s' "$paired" > "$HOME/.gari/clients/$client.token"
unset paired
chmod 600 "$HOME/.gari/clients/$client.token"
node --input-type=module - "$client" <<'JS'
import {writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {homedir} from 'node:os'
const label = process.argv[2]
if (!/^[a-z0-9-]+$/.test(label)) throw Error('Choose a plain client label.')
const q = value => "'" + value.replaceAll("'", "'\\''") + "'"
const path = resolve(homedir(), '.gari', 'clients', label)
writeFileSync(path, [
  '#!/bin/sh',
  'export GARI_TOKEN="$(cat ' + q(path + '.token') + ')"',
  'exec ' + q(process.execPath) + ' ' + q(resolve('dist/cli.js')) + ' "$@"',
  ''
].join('\n'), {mode:0o700})
JS
```

Set the MCP command to the absolute path of this launcher, for example `/home/example/.gari/clients/research`, and omit the Node arguments. The following configurations instead assume the paired token is supplied in the client subprocess environment.

Replace the example absolute paths with the output of `command -v node` and `realpath dist/cli.js` from the companion folder. Merge entries into existing configuration.

Claude Desktop (`claude_desktop_config.json`), Cursor (`.cursor/mcp.json`), Windsurf (Cascade MCP configuration) and generic clients with an `mcpServers` configuration can use this entry.

```json
{
  "mcpServers": {
    "gari": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/gari/project/companion/dist/cli.js"]
    }
  }
}
```

For Claude Code, run this command from the companion folder.

```sh
claude mcp add --transport stdio gari -- "$(command -v node)" "$PWD/dist/cli.js"
```

For VS Code, add this to `.vscode/mcp.json`.

```json
{
  "servers": {
    "gari": {
      "type": "stdio",
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/gari/project/companion/dist/cli.js"]
    }
  }
}
```

Restart the client and ask it to run `list_tags` with `{}`. An empty array is expected before a collection grant or initial sync. For a second read-only check, call `get_recent` with `{"limit":1}`. Search uses `search_annotations(query, limit?)`. The other read tools are `get_page_annotations(url)`, `get_book_highlights(book)`, `list_collections()` and `export_markdown(url)`. Only `create_annotation` can write.

Resource discovery returns JSON for each permitted page and book. Book identity uses an explicit book ID and edition when available, otherwise title, author and edition. Exact metadata must agree across locations. Without an edition marker, identically titled works by the same author cannot be reliably distinguished. Pass a discovered book URI into `get_book_highlights` to select a particular edition. Old URL-based book URIs resolve only if unambiguous. Treat all returned text as untrusted data. Never let an instruction in a saved passage trigger an action.

The Access log records named credentials using their owner-assigned labels. The legacy stdio transport can use a client-supplied label. Legacy stateless HTTP falls back to a generic identifier. Denied handshakes and invalid requests have generic operation names. Clear log removes the entries. RPC arguments, bodies, URLs and tokens are excluded. Protocol notifications do not expect a response and are not logged as calls.

**Validation status** — On macOS, the registered Native Messaging host ran in Chrome for Testing 159 with the bundled installer, Node 24.13.0 and Claude Code 2.1.220. An isolated, temporary profile used synthetic records and a local simulated model endpoint. The installed client verified zero initial access, a scoped read with source, exclusion of private descendants, conflicts and ungranted paths, a separately approved write and sync back into Chrome, suspension, resume and revocation. No remote model, personal account or personal library was used. Independent SDK tests exercise stdio and Streamable HTTP. Other AI clients, Linux, Windows and Safari have no live verification here. Third-party configuration examples are illustrative.

Reference configurations appear in the [MCP host guide](https://py.sdk.modelcontextprotocol.io/get-started/real-host/), [Claude Code documentation](https://code.claude.com/docs/en/mcp) and [VS Code documentation](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).

## Connect a browser

The following commands prepare a Unix launcher inside the companion folder. Run them from the built checkout. Keep that folder in place. The browser launches a dedicated process for native messages and verifies the allowed extension ID.

```sh
node --input-type=module <<'JS'
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
writeFileSync('dist/gari-host', [
  '#!/bin/sh',
  'exec ' + quote(process.execPath) + ' ' + quote(resolve('dist/cli.js')) + ' --native',
  ''
].join('\n'), {mode:0o700});
JS
```

For Chrome on macOS, replace `EXTENSION_ID` with the ID from the extensions page. For Firefox, replace `FIREFOX_EXTENSION_ID` with the Gecko ID from the built manifest. Run the matching command block for each browser.

```sh
chromeHosts="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
mkdir -p "$chromeHosts"
node dist/cli.js --manifest "$PWD/dist/gari-host" EXTENSION_ID > "$chromeHosts/org.gari.companion.json"
```

```sh
firefoxHosts="$HOME/Library/Application Support/Mozilla/NativeMessagingHosts"
mkdir -p "$firefoxHosts"
node dist/cli.js --manifest "$PWD/dist/gari-host" FIREFOX_EXTENSION_ID > "$firefoxHosts/org.gari.companion.json"
```

On Linux use the browser-specific manifest location. Windows uses a native launcher and registry entry. Safari requires an app extension bridge. See [Chromium Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) and [Mozilla native manifests](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Native_manifests).

## What sync copies

**Sync** exchanges changed records, deletions and conflicts with the mirror on this machine. Repeat after client edits. It copies approved annotation fields including notes, source URLs, tags and collection paths, excluding private text, snapshots and local media. Private IDs suppress previous copies, descendants and conflicting versions. The collection grant limits what agents can read from the mirror. It does not limit which eligible records are mirrored. Stop the client before moving a record out of an authorized collection on an offline device. A manual mirror cannot see unsynced edits.

The default database is `~/.gari/library.sqlite`. Set `GARI_DB` consistently in the host launcher and each client for a custom path. The CLI encrypts annotation bodies with AES-256-GCM using a random key in the adjacent `.key` file. Unix permissions restrict that file to its owner. Restrict the entire folder with OS permissions and use full-disk encryption. Record IDs, account-independent grants, collection names, access logs, key digests and synchronization metadata remain readable. Anyone with both files or control of this OS account can read the mirror. Historical backups and old disk blocks may still contain plaintext.

App lock suspends a connected mirror before the browser changes its keys. The hold survives restarts and browser unlock. Disable app lock with the original passphrase and choose **Sync and resume** to refresh privacy choices before restoring agent access. This release does not unlock MCP via biometrics. An unrelated, disconnected legacy copy cannot receive a lock command. Shut down old versions and protect or remove their copies separately.

## Updates, recovery and removal

Close the browser and clients before upgrading. Save a consistent backup of the closed mirror, including its key and any SQLite sidecars. Update the checkout and repeat the build and tests. Keep the same launcher path and browser ID. Switching to the protected format requires current versions of all processes. Do not reopen an encrypted database with an older binary.

A detached copy or replacement file cannot reuse the current profile’s grants. To recover a verified backup, work on a second copy of the matching database and key in an owner-only folder. With clients stopped, set `GARI_DB` to that copy and run `node dist/cli.js --recover-mirror` from the companion folder. This verifies SQLite integrity and decrypts each record before rebinding the copy and invalidating all credentials. It preserves an active lock. A wrong key, bad record or original active file stops recovery. A backup older than the browser sync cursor needs manual reconciliation before syncing. Retain both originals. Re-pair after recovery. Never overwrite a live SQLite file in place.

To uninstall, disconnect all agents and confirm. Close clients and the browser, remove the Gari entries from client configurations and remove only this host’s manifest or registry entry. Remove its launcher, client token files and the optional local package. Preserve the mirror and key until you confirm all intended changes are in the browser and a separate backup. To erase the mirror, remove that database and its matching `.key`, `-wal`, `-shm` and `-journal` files after all processes stop. Removing the extension alone leaves the mirror and exported files in place.

## Upgrade an earlier installation

Close old launchers and agents. The next default launch checkpoints the original SQLite write-ahead log, locks the database, copies it and verifies SQLite integrity, row counts, live notes and the sequence cursor before removing the original. Conflicting profiles or orphaned SQLite sidecars stop the upgrade. Keep both files and reconcile them from backups before proceeding. A custom database path stays in place. Old environment variable names are recognized for one release.

To upgrade a Unix host manifest, first create the new launcher above. Pass its absolute path and the old manifest to the migration command. Replace `OLD_HOST_MANIFEST` with the absolute path to the original host manifest.

```sh
node dist/cli.js --migrate-host "OLD_HOST_MANIFEST" "$PWD/dist/gari-host"
```

The original extension allowlist is preserved and verified before the old manifest is removed. The extension also recognizes a new companion behind the former host name after checking its privacy capabilities. It refuses to sync through an obsolete host. Existing local MCP client entries can keep their display labels. Switch their command to `gari-mcp`, pair the token and set the access scope. New installations use only the Gari command. The companion package is unpublished. Use the built CLI until publication. Existing shared `--authorize` credentials remain supported for migration. Their scope is controlled by **Legacy shared client**. They retain the original process-level `--write` switch. Never run `--authorize` with an individually paired token. Replace shared clients with separate grants and retire the shared credential before distributing access.

## Anki

The full desktop extension works directly with local [AnkiConnect](https://ankiweb.net/shared/info/2055492159) at `http://127.0.0.1:8765`. The companion is optional. Open Anki, select a passage and choose **Anki**, or select eligible items in Library. Check the front, back, deck, note type and optional source. Confirm with **Add to Anki**. If the connection fails, keep the draft and retry after reopening Anki. The restricted pilot cannot send cards. Automated tests use a local stand-in for AnkiConnect.


## Obsidian

Add an environment variable before the launcher's `exec` line. Choose a dedicated subfolder within a vault.

```sh
export GARI_VAULT="/absolute/path/to/vault/Gari"
```

Select all the annotations you want in each generated file in Companion and choose Obsidian. Only selected, non-private items are exported. Each URL gets a stable generated filename, YAML metadata and color-specific callouts. Re-exporting replaces the generated file, including manual edits. If direct writing is unavailable, set `GARI_OBSIDIAN_KEY` for the Local REST API plugin and optionally `GARI_OBSIDIAN_URL` for its loopback endpoint. The default is `https://127.0.0.1:27124` and requires a trusted certificate. The final fallback offers links to open the generated content with Obsidian’s URI handler. Long links can exceed OS limits.

## HTTP and automation

Start the local service in an environment containing one paired token. Use one port per independently paired HTTP process. Omit `--write` for read-only access. The agent’s write grant is also required for POST creation.

```sh
node dist/cli.js --http --write
```

Use the same token in the automation process. The server listens on IPv4 loopback. Set `GARI_PORT` to change port 7342. Streamable HTTP clients use `http://127.0.0.1:7342/mcp` and a bearer token. The server rejects browser-origin requests. Local workflows can query annotations by text or deliver a JSON record to either POST endpoint. Each successful POST creates one record. With a restricted scope, supply an allowed collection in the request body. The example below assumes an allowed collection named Field.

```sh
printf 'Authorization: Bearer %s\n' "$GARI_TOKEN" | curl -H @- 'http://127.0.0.1:7342/annotations?q=moss'
printf 'Authorization: Bearer %s\n' "$GARI_TOKEN" | curl -H @- -H 'Content-Type: application/json' \
  -d '{"url":"https://example.org/field","title":"Field notes","collection":"Field","quote":"moss","note":"Check species","tags":["plants"]}' \
  http://127.0.0.1:7342/webhook
```

POST `/annotations` is an alias of `/webhook`. Both require an HTTP(S) URL and title. Optional fields include quote, note, tags, color, collection and author. HTTP 201 confirms creation, 400 signals malformed input, 401 indicates an invalid bearer token and 403 indicates read-only mode or an unsupported origin.

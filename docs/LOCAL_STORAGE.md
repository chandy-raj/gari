# Encrypted local storage

The extension and standalone web library use separate browser origins. Each creates its own IndexedDB database named **Gari vault** on first use. No account or network request is needed. All application records in the vault are encrypted by default, including annotations, tags, snapshots, captures, PDFs, outlines, classroom work, local backups, sync journals and settings written through the vault API.

## Storage format

- The browser generates two independent non-extractable WebCrypto keys. AES-256-GCM encrypts each record with a fresh 96-bit random nonce. HMAC-SHA-256 makes opaque keys for primary-key lookups and URL matching. With app lock off, the browser persists both CryptoKey objects by structured clone. They are unrelated to the optional account sync key.
- The authenticated data binds the format version, store, opaque primary key and URL index. Changed indexes and swapped ciphertext fail authentication on read. A missing or mismatched key cannot silently replace a populated vault. The search index and sorted results are built in memory after decryption.
- Record counts, store names, approximate encrypted lengths and equality of URLs within the annotation store remain observable. Local encryption cannot detect deletion or rollback of a complete valid record.

## Upgrading an existing profile

On opening the vault, Gari checks the previous main, attachments, classroom and research databases under both former and interim names. Close other tabs running the older version and allow enough disk space and memory for another copy.

Each source is locked for an exclusive version change. Gari copies its rows into a destination transaction, then rereads the committed encrypted records in a separate transaction. It verifies every record against the original serialized content, including binary data, and checks counts. Only then does Gari retire that source’s stores and delete the empty database. Matching records are safe to retry. Different content under the same ID, unsupported data, missing keys or a failed verification stop the upgrade. Keep the profile intact and close other tabs before retrying. A completed source can already have moved to the vault when a later source reports an error.

## Optional app lock

Open **Settings → Privacy & security → App lock** and choose a unique passphrase of at least 12 characters. Choose 1, 5, 15, 30 or 60 minutes of inactivity before the library locks. Store the passphrase separately before enabling the lock. **Losing it also locks you out of the backups in this vault.** The account service cannot reset this passphrase. To remove protection, unlock the library and enter the passphrase again in Settings.

Enabling app lock replaces the default keys. Gari generates 64 random bytes for fresh AES and HMAC keys, imports them as non-extractable CryptoKeys and wraps the bytes with AES-256-GCM. A 16-byte random salt and Argon2id v1.3 with 19 MiB, two passes and one lane derive the wrapping key from the NFC-normalized passphrase. The envelope uses a fresh 12-byte nonce and authenticates the version and idle duration. Gari verifies that it can unwrap the new keys before replacing existing records. Only the wrapped bytes, public parameters, an encrypted check record and a session generation ID are stored with the protected vault. A copied protected vault allows offline passphrase guesses. A strong, unique passphrase matters.

Enabling or removing the lock re-encrypts every table and rebuilds keyed indexes in a single transaction. It rereads each replacement and compares the decrypted bytes with the original before committing. A failed authentication, write or verification aborts the transaction. Keep the window open and allow free memory and disk space for the transition. Removing the lock creates fresh default keys. Legacy databases discovered on a protected profile are migrated only after unlock.

Choose **Lock now** in Settings or press **Ctrl/⌘ + Shift + L** with focus inside the library or popup. The lock removes the library and popup contents, clears the active keys and invalidates the previous session. Unlocked views of the same origin can exchange non-extractable keys in memory over BroadcastChannel. A running extension background worker can keep the session alive after a window closes. Keys expire on inactivity and disappear on full browser shutdown. Browser timer suspension can delay notifications, so access also checks expiry and the current session generation. This build supports a local passphrase. It does not offer biometric or passkey unlock.

## Encrypted library backup

Under **Settings → Backups & sync**, choose **Encrypted library backup** and keep the downloaded .gari file separate from its passphrase. Use a new empty browser profile to restore it. Only open backups you made. The file is limited to 128 MB and 250,000 records. Restore rejects an occupied library, stored connection settings and existing sync journals. Use a new offline profile. The portable format uses Argon2id with a fresh 16-byte salt, 64 MiB, three passes and one lane, then XChaCha20-Poly1305 with a random 24-byte nonce. The version label is authenticated. A wrong passphrase or damaged file stops the restore. Restored records are encrypted with the destination profile’s keys. Gari cannot recover a lost passphrase.

This archive covers annotations (including private ones), saved page text, PDFs, screenshots, outlines, collections, saved searches, color keys, words, imported dictionaries, lenses and synthesis. It omits account and agent credentials, sync and sharing state, classroom files, drafts and device preferences. Watches are disabled on restore. Automatic checkpoints keep three days of annotations inside the current profile and only replace missing items. Neither kind of backup includes your server recovery key.

## Boundaries and recovery

A non-extractable key prevents export through the WebCrypto API. The browser can still use it. Malware, a compromised extension, malicious code served from the standalone library’s origin, or anyone with access to an already unlocked session may be able to decrypt records. A working copy of a default, unprotected browser profile may retain access to its device keys. Use OS account protection and disk encryption. Keep an independent export in a protected location. Losing the browser key makes local encrypted records unrecoverable, including local backup copies.

The browser controls physical deletion and compaction. Earlier plaintext records and retired keys may persist in old logs, disk snapshots or backups after a logical migration or key rotation. The browser and OS control memory reclamation. Locking cannot recall material already displayed, copied, downloaded or sent to another process. The vault does not cover browser history, downloads, explicitly exported files, the companion database or items written outside this API.

The [live-profile test](../project/e2e/vault-profile.spec.ts) copies a fresh Chromium profile while running, searches the copy for UTF-8 and UTF-16 private markers and inspects live IndexedDB records for the encrypted envelope. It checks for readable fields on disk. It does not establish resistance to a functioning cloned profile or forensic recovery. The [upgrade test](../project/e2e/vault.spec.ts) checks the signed-out migration and reload. [Unit tests](../project/tests/vault.test.ts) cover binary round trips, missing keys, record substitution, failed updates and conflicting legacy data.

[App lock tests](../project/tests/vault-lock.test.ts) cover key rotation, incorrect passphrases, tampering and rollback. The [browser restart test](../project/e2e/vault-lock.spec.ts) enables protection on existing data in an isolated Chromium profile and checks two library views, popup search, idle expiry, the manual shortcut and a full restart.

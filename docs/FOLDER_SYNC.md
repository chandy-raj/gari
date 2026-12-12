# Encrypted folder sync

Folder sync is optional. It works in browsers that offer a writable directory picker. No account, provider API key or Gari server is involved.

1. On the first device, open **Settings → Devices → New folder**. Save the generated folder key in a password manager or another protected location outside that folder. Anyone with the folder and key can read its history and add changes.
2. Choose **Choose folder** and select a local directory, removable drive or directory already synchronized by another program. Gari creates a `gari-sync` subdirectory. Keep its files together and let the provider finish copying them.
3. On the other device, choose **Join folder**, enter the same key and select the parent directory containing `gari-sync`. This merges both libraries. Use **Sync folder** after offline edits, or leave the tab open for automatic checks every minute.
4. **Stop folder sync** closes the connection. Closing or reloading the library tab also disconnects. To reconnect, choose **Join folder** with the saved key. The folder handle and secret are held in memory during the session. The encrypted local merge journal survives a restart.

## What travels

The encrypted change log includes annotation text and metadata, including private annotations intended for your own devices. Use a different sharing feature to send selected records to someone else. Cached snapshots, PDFs, original image bytes, local settings, accounts and classroom files stay on each device. The provider sees the fixed subdirectory name, opaque filenames, padded file sizes, counts and filesystem timestamps.

The browser generates 256 random bits for the folder secret. HKDF-SHA-256 derives a separate key for this format. The bundled `@noble/ciphers` implementation of XChaCha20-Poly1305 encrypts each change with a fresh 24-byte nonce and authenticates the format. Files are padded in 4 KiB increments and named by the SHA-256 digest of their ciphertext. Their names contain no titles, URLs, device names or annotation identifiers.

## Recovery and limits

Gari appends immutable files so offline writers can merge changes without overwriting each other. It verifies the file hash, authentication tag, encrypted parent references and previously seen filenames before applying changes. A failed write leaves the exact pending file in the encrypted local journal. Restore access or free space, then retry. For missing or altered files, let copying finish or restore the original folder from a trusted backup. Keep the local profile intact.

Independent text edits merge through Yjs. Simultaneous edits to the same scalar field may resolve to one value. A deletion can win over an edit. A new device cannot detect a provider hiding all evidence of a newer branch. The log grows over time and contains historical versions, including deleted data. Deleting a local annotation does not erase historical ciphertext or provider backups. To replace a compromised key, stop sync on every device and start a new folder with a fresh key. Protect or retire the previous folder separately.

The [browser test](../project/e2e/folder-sync.spec.ts) uses two independent offline Chromium profiles and real browser-managed directories. It substitutes the native folder chooser, transfers only file bytes between profiles and checks conflicting edits, tampering, wrong keys, missing files and a failed write followed by retry. Native picker permissions, USB hardware and third-party cloud clients remain manual checks. This covers the folder portion of P-20. QR pairing requires separate verification.

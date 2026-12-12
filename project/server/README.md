# Optional encrypted sync

From the repository’s `project/` folder, start the loopback service with Docker Compose.

```sh
docker compose -f server/compose.yaml up --build -d
```

The image downloads PocketBase 0.40.6 for Linux AMD64 or ARM64, verifies the archive SHA-256, and runs as a non-root user. A named volume holds the database. Only the loopback port 8090 is published. Set up the administrator through the local PocketBase installer before opening the service to other machines. Back up the volume and test restores before updates. Configure SMTP and the public application URL for mail delivery. Enable supported OAuth providers in PocketBase and register redirect URLs with the providers. Keep client secrets on the server. Use a dedicated HTTPS origin and protect the management interface when self-hosting beyond loopback.

## Sign up or sign in

For a configured build, set `WXT_GARI_SYNC_URL` to the service’s HTTPS origin before building the extension and web library. This is a public endpoint. Keep credentials and SMTP secrets off the client. Open **Settings → Account & devices**. A configured build offers **Sign in by email** and **Use password**. To use your own service, choose **Use custom server**, enter the address and choose **Connect**. An unconfigured build stays local until you connect a server. Gari accepts plain HTTP only for loopback development. An older saved endpoint moves into encrypted browser storage after an exact readback. Opening a configured account panel sends no account request.

Enter an email address and choose **Send code**. Enter the eight digits from the message in the requesting tab and choose **Verify code**. The same flow creates an account on first verification or signs in an existing user. To use a password, first verify your account with an email code. Choose **Use password**, enter the same email and select **Set or reset password** to request a secure link. Once you have set a password, choose **Use password** and sign in with your email and password. This option requires email and password authentication on the server. Unverified accounts cannot sign in with a password. Direct public registration is disabled, including on loopback.

Save the generated sync key separately before choosing **Start sync**. Enter the same key on each device. Signing in or resetting the password cannot recover this key. The library tab handles updates while open. Closing it clears the in-memory credentials. Use a separate browser profile for another account.

### Email security and delivery

Configure PocketBase’s public application URL, SMTP credentials and sender on the server. Use TLS, configure domain authentication, disable tracking and keep request bodies out of proxy logs. Before a public deployment, verify delivery to an inbox the operator controls. The automated tests intercept outgoing mail in a temporary local directory. They do not exercise external delivery.

The request endpoint sends the same message and response shape regardless of account existence. It stores a keyed mailbox digest, a random challenge, a keyed code digest and temporary attempt counters. Only successful verification reads or creates the account and issues a PocketBase session. The account then contains its sign-in email. Email delivery necessarily discloses the recipient and code to the email provider.

Codes expire after ten minutes. **Resend code** replaces the previous challenge. Five incorrect attempts invalidate a code. The server allows three sends per address in a fifteen-minute window and limits each request source to eight sends and twenty verification requests per minute. Expired challenge state is cleared by a five-minute cleanup job after both the rate window and the most recent code have elapsed. Only an administrator can inspect that state.

**Devices** lists active sessions by browser family and last renewal. Revoke a device to stop its authenticated requests and group updates. **Sign out everywhere** invalidates all sessions. These controls affect server access. Copies already stored on the local device remain readable.

Under **Sharing**, select an item, page or collection and choose **Create link**. Anyone with that complete link can open the copy. Under **Groups**, create a group, select a role and generate an invitation. To join, sign in on the same service and paste the invitation URL under **Groups**.

## Removing group members

Use **Groups → Manage members** on the owner’s device. Match the member’s group-specific credit with the author shown in the discussion. Choose **Remove**, review the warning and confirm **Remove and rotate key**. The owner’s client generates a fresh group key. The server checks the current roster and key version, cancels outstanding invitations, removes the departing membership and saves the new encrypted key packets together. An outdated group cannot post until its keys are refreshed. Remaining members can use **Refresh groups** to reload their membership and earlier messages.

New invitation fragments carry a separate random wrapping secret for each invitation. Treat a complete invitation as sensitive, including when it is forwarded by email. The owner stores an encrypted copy of each wrapping secret and each member protects their own copy with their sync key. Remaining members receive the new key plus the earlier keys needed to decrypt history. Already downloaded content and earlier group keys cannot be recalled.

The migration adds fields and treats existing messages as version zero. Back up the data directory and upgrade clients and server together. If a remaining membership lacks an independent wrapping secret, removal stops before any change. Re-invite each remaining legacy member with the updated client and have them accept the new invitation. Recheck the roster before removal. No key is derived from an old group secret. An honest server must enforce membership and version checks. A compromised client or a member who deliberately forwards a new key can still disclose content.

## Local verification

Use Node 24, the repository packages, a Chromium build and the official PocketBase binary matching [checksums.txt](checksums.txt). The test uses an ephemeral administrator and port. It creates a dedicated temporary database and exits after testing. It never targets the configured sync service.

```sh
npm ci
npm run build
npm run build:pwa
npx playwright install chromium firefox webkit
POCKETBASE=/absolute/path/to/pocketbase node server/integration.mjs --browser
```

Omit `--browser` for the API and two-store transport tests. The full run also saves Playwright results under `server/test-results/`. See the [threat model](../../docs/THREAT_MODEL.md) for boundaries and remaining work.

# Decisions

- Use an isolated repository under outputs/gari so commits affect only the deliverable.
- Keep release-only placeholders out of the build so local development can proceed without credentials.
- Restrict the optional pilot package to example.org and English Wikipedia. Testers can try the main offline flow without all-sites access or a backend.
- Use a separate ephemeral database and isolated headless browsers for sync tests. The test harness creates its own temporary administrator and disables system browser launching.
- Remove known credential parameters from saves. Strip the complete query and fragment from shared URLs to reduce accidental disclosure.
- Self-hosting and account sync are optional. Use non-extractable browser keys and encrypted records for local storage. A complete running profile can still use its keys. Keep sync keys and tokens in memory.
- Keep native application checks pending when only the document structure, generated URI or registration was verified. Never infer completion from a bundle build.
- Publish source and documentation as a development preview. Only version tags with all 102 accepted workflows and passing checks can produce a public release package.
- When a verified coffee URL is configured, count newly saved page highlights locally up to 50. The next sidebar can claim one dismissible link across all tabs. Never show a placeholder donation link.

- Use one email-code flow for signup and returning users. Create the account only after mailbox verification to avoid exposing account existence during a code request.
- Keep the unpacked installation directory stable. A Gari link provides the new name without changing the source path used for extension identity.
- Preserve the historical Firefox identifier and wire authentication context. They are compatibility constants and are never shown as branding.
- Choose unlisted Chrome distribution for the beta as requested. The offline ZIP remains separate from the store package.
- Prefer emailed numeric codes for configured test servers at the owner's request. Anonymous passkeys and OPAQUE are separate, pending protections.
- The hidden editor never sends a secret through the host page. The visible highlight registry and generic frame shells can still disclose extension presence.
- Keep device preferences local until encrypted synchronization is verified. Do not use browser account sync implicitly.
- V2 uses a native side panel or a separate source-bound extension tab. Page selection never creates a sidebar frame.
- Keep personal symbols in a closed drawing layer and notes, labels and images in extension-owned frames. The surrounding page can still detect visible shapes and frame locations.
- Use local study cues and sticker packs. Remove online image search in 0.3.3, retain previously saved images and distribute the Lucide notices.
- Require acknowledged companion suspension before enabling app lock after a prior sync. A previously copied SQLite file still needs operating-system protection.
- Exclude private notes, page pins and stickies from classroom exports. Keep only expected structured fields on classroom import.
- Default new encrypted share links to seven days. Offer one day, thirty days or no expiry. Preserve pre-upgrade links and enforce expiration on the server.

## V2 reader workflow · 9 December 2026

- Reading actions belong in the compact strip. A color saves immediately. A linked note opens the extension editor next to the page. The full tag and collection lists load on picker focus.
- Old color values stay in saved data, exports and selectors. Show Yellow, Green, Blue and Pink in the controls.
- Move all outgoing sharing to a reviewed Library action. This deliberately replaces D-39’s original page-to-group entry point. Keep D-39 pending in the original count and verify the replacement independently.
- Keep access to a collection separate from publication and personal backups. Every new agent needs its own credential, grant and explicit write opt-in. No client or account is configured by default.
- Keep the two-site pilot and the development build separate. Use fresh profiles for testing. Neither package is a store submission.

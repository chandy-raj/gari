# Blockers

The default developer directory lacks the Safari converter. Xcode.app includes it, but invoking it with DEVELOPER_DIR set stops at the unaccepted Apple license. The WXT Safari build can be generated independently. Run the conversion script after accepting the agreement.

Chromium blocked a loopback embed from opaque and mocked origins under local network access protections. The public widget passed on a second real loopback HTTP origin. Browser protections stayed enabled.

A direct popup URL lacks the active-tab grant. Browser-level CDP Extensions.triggerAction provided the native grant, and captureVisibleTab passed. Selecting a native context-menu entry remains outside the Playwright page API.

The macOS Chromium headless shell failed to load its ICU data. Playwright’s full headless Chromium channel passed the same offline and accessibility checks.

The Chrome pilot has a separate restricted manifest. Its complete handout was exercised from an unpacked ZIP against synthetic HTML at the two allowed URLs. Test with public sample content only. No external tester has confirmed the experience yet.

Playwright can inspect a mailto URI but a system mail handler would leave the isolated environment. No actual default mail client was opened. Acrobat, Preview, iPhone, iPad and Android validation require the corresponding apps or devices.

Docker is unavailable in the development environment. Local server verification uses the checksum-verified PocketBase executable and temporary databases. The container image, backups and disaster recovery need a separate deployment check.

One Chromium process stalled during Playwright launch, before its web-search test began. Three separate reruns of that scenario passed. The fixture now has a dedicated launch deadline so this infrastructure fault surfaces separately from a test timeout.

The signed-out Chromium proxy also observes browser-initiated connections. First it detected speculative preconnects for mocked navigations, then Chrome Autofill, then additional browser services after overriding Playwright's default feature flags. It now rejects every proxy tunnel and checks extension requests independently. Document preconnects and the browser-only Autofill attempt are classified separately. Standalone browser, server and third-party integration fixtures still need equivalent coverage before P-01 through P-03 can pass.

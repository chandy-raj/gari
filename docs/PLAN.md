# Gari architecture plan

## Upgrade before new functionality

Preserve the Git graph, extension identity and store identifiers. Keep the installed unpacked path stable. Centralize the product name, generate icons and assemble the release using the same source on each target. Copy existing databases and companion files through verified migrations. Never remove a source on conflict, failure or incomplete verification. Preserve historical encrypted wire formats and check recovery from old exports. Keep personal identifiers out of new commits and repository files.

## Local data and privacy

Use an extension-owned background worker and extension-origin editors. Protect device data before persistence and keep query indexes in memory. Limit content script eligibility before reading page text, exclude credentials and sensitive sites, and require an explicit choice before a network integration can run. Audit outbound requests in browser tests. Do not offer legacy credential transmission as anonymous authentication. Isolate development services from normal builds. Record unimplemented protections and incompatible features in the acceptance report.

## Product and distribution

1. Test the upgrade, establish the dark-first palette and theme controller, and create the offline privacy harness.
2. Build selection tools, local annotation metadata, and search with typed filters.
3. Integrate offline reader, captures, stickies, private memory aids and reading tools.
4. Verify Chromium, Firefox, Safari and installable web builds separately. Native device checks stay open until exercised.
5. Exercise transfer, fixtures and export round trips with encrypted storage.
6. Layer device controls, encrypted folder transport and optional identity on local storage.
7. Add opt-in integrations. Scope companion access and log requests locally.
8. Check PDF placement, portable annotations, outline order and bibliography rendering.
9. Require explicit sharing, restrict public data and test group boundaries.
10. Minimize classroom records and verify erasure.
11. Publish a static, self-contained site via GitHub Pages. Run builds, browser tests, license checks, dependency scans and all 102 acceptance checks before a release. Require owner-provisioned domains, accounts and legal review before the applicable launch steps.

Use test-driven changes and independent browser profiles. CI derives progress from actual test results. A passing partial test alone never clears a requirement.

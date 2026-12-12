# Contribute

Use Node 24 and run build commands from `project/`. Install dependencies with `npm ci` and `npm ci --prefix companion`. Build the companion with `npm run build --prefix companion`. Install the isolated browser engines with `npx playwright install chromium firefox webkit`.

Write a failing test, make the smallest change that satisfies it, and run the checks in [the CI workflow](workflows/check.yml). Add a D-ID to the start of a browser test only when it exercises the whole acceptance criterion. Generate [parity](../docs/PARITY.md) from the full results with `node scripts/parity.mjs`. Include light and dark screenshots for interface changes. Use generated data.

Keep commits focused. Document schema decisions, security implications and compatibility limits. Follow [security reporting](SECURITY.md) for confidential reports.

## Contributor agreement

Read [the contributor agreement](../docs/legal/CLA.md). You retain your copyright and permit the owner to relicense your contributions commercially. Sign using the CLA Assistant prompt on your pull request. Do not put contact details, credentials, exports or real annotations in a patch. External contributions stay pending until the agreement has had legal review and signature enforcement is active.

Use D, L and P identifiers for complete browser workflows. Prefix incomplete checks with “Partial”. Never replace a manual or untested acceptance step with a success claim.

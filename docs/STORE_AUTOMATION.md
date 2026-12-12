# Store updates

[Store updates](../.github/workflows/store-updates.yml) submits new versions of existing Chrome Web Store, Firefox Add-ons and Edge Add-ons listings. It requests normal store review. Approval and public availability remain with each store.

**Adding a complete set of repository secrets enables live submissions for that store on future eligible releases.** Leave all sets empty until the owner has confirmed the final product name, reviewed permissions and disclosures, and completed each first submission using the [store kit](STORES.md). Configure the intended distribution audience in each dashboard before enabling uploads. Protect the default branch, release tags and workflow files. Anyone able to change trusted workflow code can affect future submissions.

## Configure repository secrets

Use GitHub Settings → Secrets and variables → Actions → Repository secrets. Keep credentials out of source files, issue reports and logs. Remove a whole set to disable that store. Empty sets skip without contacting the vendor. A partial set fails that store before any API request. Other stores run independently.

### Chrome Web Store

Set `CHROME_PUBLISHER_ID` and `CHROME_EXTENSION_ID` from the existing listing. Enable the Chrome Web Store API and authorize an OAuth client for `https://www.googleapis.com/auth/chromewebstore`. Store `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET` and `CHROME_REFRESH_TOKEN`. Use the [Google authorization guide](https://developer.chrome.com/docs/webstore/using-api).

The job exchanges the refresh token for short-lived access, [uploads the Chromium package](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/media/upload), checks [asynchronous upload status](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/fetchStatus) when needed and requests [default publication after review](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/publish). It never requests a review exemption.

### Firefox Add-ons

Set `AMO_ADDON_ID` to the existing add-on GUID. It must match the packaged Gecko ID. Use the [Mozilla API authentication guide](https://mozilla.github.io/addons-server/topics/api/auth.html) to obtain `AMO_API_KEY` and `AMO_API_SECRET`. Complete the listed add-on metadata and license in advance.

Each API request has a fresh, two-minute JWT. The job uploads the Firefox package to the listed channel, waits for validation, then submits a [new version with review source](https://mozilla.github.io/addons-server/topics/api/addons.html#version-create). The source ZIP comes from the tagged commit and includes the extension sources, assets, configuration, dependency lockfile, license and README. A reviewer can build it with Node 24, `npm ci` and `npm run build:firefox`. Update the archive allowlist in [the script](../project/scripts/store-updates.mjs) if build inputs move.

### Edge Add-ons

Set `EDGE_PRODUCT_ID` from the Partner Center listing and obtain `EDGE_CLIENT_ID` and `EDGE_API_KEY` for the [Microsoft Edge Add-ons v1.1 API](https://learn.microsoft.com/en-us/microsoft-edge/extensions-chromium/publish/api/using-addons-api?tabs=v1-1). The job uploads the Chromium ZIP, waits for draft processing, submits the draft and checks the publish operation. Keep unrelated edits out of the store draft. Microsoft publishes the current draft as a unit.

## Release checks

1. Merge the release commit into the default branch. Tag that commit with a stable version such as `v1.2.3` matching the packaged manifest version.
2. The [Check workflow](../.github/workflows/check.yml) must pass its tests, parity gate and secret scan, then create the GitHub release. A skipped release job produces no submissions.
3. GitHub starts the downstream [workflow_run](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run) on the default branch. The verifier checks the originating workflow, repository, successful push jobs and latest public stable release. The release must have been published during that run's release job. Its tag must resolve to the triggering commit in the default branch history.
4. Each store uses the original run's release packages. The SHA-256 digest must equal the published GitHub asset digest. The manifest must match the target, MV3 and release version. No artifact code runs in the upload job. Credentials are passed only to the matching submission step.

If an operation fails or times out, check the dashboard for a pending submission before acting. Status polling is bounded. The script never retries a write or follows redirects. Rerunning the store workflow skips submission to avoid duplicate writes. Handle recovery through the store dashboard or issue a new version after resolving the problem. Do not start manual uploads concurrently with automation.

Opera updates remain manual through the Opera developer portal. Safari requires a converted, signed application and Apple developer setup. This workflow does not submit to Opera or Apple.

## Offline verification

Run `node --test scripts/store-updates.test.mjs` with Node 24. Tests inject mock responses and exercise release provenance, package checks, credential gating, API paths, authentication, validation and failure handling. They do not invoke live stores or establish that a particular account can publish.

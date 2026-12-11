# Developing Gari

From the project root, use Node.js 24 and npm to build the extension and run the checks.

```sh
npm ci
npm run build
npm run typecheck
npm run lint
npm test -- --coverage
npm ci --prefix companion
npm test --prefix companion
npm run build:beta
npm run build:firefox
npm run build:safari
npm run build:pwa
npx playwright install chromium firefox webkit
npm run e2e
```

Follow the [companion guide](COMPANION.md) for instructions on connecting a browser or an MCP client.

## Other builds

For the separate Everyday Chrome preview, run `npm ci` and `npm run build:everyday`. Load `.output/everyday` from Chrome’s **Load unpacked** control in a separate test profile. Keep your existing installation and make an encrypted library backup before switching folders. A different folder can have a different extension ID and an empty library.

Everyday works on permitted HTTP and HTTPS pages. It excludes private windows and disables connected services. Click Gari to open Chrome’s side panel. Use Alt+J and Alt+K to move between highlights. Browser pages and the Chrome Web Store are restricted. Open local PDFs with **Add → Upload document**. The instructions below also cover the separate development build.

Use Node.js 24 and npm from the repository root.

```sh
npm ci
npm run build
```

In Chrome, Brave, Edge, Arc, Opera or Vivaldi, load `.output/chrome-mv3` as an unpacked extension. In Firefox, run `npm run build:firefox`, then load `.output/firefox-mv3/manifest.json` temporarily at `about:debugging`. For Safari, run `npm run build:safari`, then `npm run convert:safari` on a Mac with Xcode configured. Native signing and mobile validation are pending. Keep test builds private.

For a restricted desktop Chrome test, run `npm run build:beta` after the Chrome build. Load `.output/private-beta` in a separate profile. [Pilot instructions](../beta/START-HERE.txt)

For an installable web library, run `npm run build:pwa`. Serve `.output/pwa` from a dedicated HTTPS origin or localhost. Open it once online to cache the application. The extension and web library use separate storage. Transfer records with an export or an optional account.

# Gari website

The static site uses the product name, icon, fonts, screenshots and documentation from the repository. The sample bundles the extension’s text selectors, colors and search index. Its annotations exist in memory only. Reloading, navigating away or choosing Reset clears them. Choosing a theme saves one browser preference.

## Local checks

Use Node.js 24 and run these commands from the repository’s `project/` folder. The root installation supplies the same search dependency as the extension.

```sh
npm ci --ignore-scripts
npm ci --prefix site
(cd site && npx playwright install chromium)
npm run build --prefix site
npm test --prefix site
npm run lighthouse --prefix site
```

Serve `site/dist` through a static HTTP server to preview it. For example, run `python3 -m http.server 8080 --bind 127.0.0.1 --directory site/dist` and open the local address. No production application server or third-party scripts are required.

The test server exercises the project prefix `/gari/`. Each generated HTML page passes through the browser request guard, axe and the internal link and fragment checker. External links are checked for allowed schemes without contacting other sites. Store and donation hosts are allowlisted at build time. The no-script run covers mobile navigation, reading and installation instructions. The interactive sample needs JavaScript and links to a silent demo when scripting is off. Lighthouse runs in a temporary Chromium profile against each local page using the default mobile configuration. A category score below 100 fails CI. Screenshots and Lighthouse reports stay in `site/reports`.

## GitHub Pages

Enable GitHub Actions as the Pages source and restrict the `github-pages` deployment environment to reviewed changes on `main`. The [GitHub Pages workflow guide](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) covers the repository settings. The workflow checks every push and pull request. Only verified main builds can deploy. The Pages artifact includes the hidden `.well-known` directory.

With no custom domain, the build uses `GITHUB_REPOSITORY` for the default HTTPS project address and GitHub links. Relative navigation keeps the repository path. A local build without that variable uses the planned domain for metadata and relative guides for navigation. The host controls origin-level files when Pages serves a project below a path. Both `security.txt` and `.well-known/security.txt` ship inside the project.

TODO(owner): Enable private vulnerability reporting and Discussions for the repository. Verify a private report can be opened. Rebuild within 300 days to renew the security contact. After registering and verifying `gari.book`, configure the Pages domain and DNS, wait for its certificate, enable **Enforce HTTPS**, set the Actions variable `GARI_SITE_URL` to `https://gari.book/` and rerun the workflow. Check the redirect from HTTP and the live policy, sitemap and security contact. Until that point leave the variable unset.

TODO(owner): Add the published store URLs to Actions variables `GARI_CHROME_URL`, `GARI_FIREFOX_URL`, `GARI_EDGE_URL`, `GARI_OPERA_URL` and `GARI_SAFARI_URL`. Missing listings lead to development setup instructions. Set the Actions secrets `COFFEE_URL` and `LICENSE_EMAIL` only to values intended for publication. The generated main site will expose the donation destination and licensing mailbox in its HTML. Neither goes into tracked source or pull request previews.

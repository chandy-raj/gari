// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFile } from 'node:fs/promises';
import { marked } from 'marked';
import sanitize from 'sanitize-html';
import { PRODUCT_NAME as name, WEBSITE } from '../lib/brand.ts';

export const escape = (text) =>
  String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
export const browsers = ['Chrome', 'Firefox', 'Edge', 'Opera', 'Safari'];
export const slug = (val) =>
  val
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const files = {
  docs: '../docs/index.md',
  migrate: '../docs/MIGRATION.md',
  companion: '../docs/COMPANION.md',
  classroom: '../docs/CLASSROOM.md',
  privacy: '../docs/privacy.md',
  threat: '../docs/THREAT_MODEL.md',
  server: 'server/README.md',
  storage: '../docs/LOCAL_STORAGE.md',
  folder: '../docs/FOLDER_SYNC.md',
};
const routes = new Map(
  Object.entries(files).map(([route, path]) => [path.split('/').at(-1), route + '.html']),
);
function resolveLink(href, repo) {
  const [path, anchor] = href.split('#');
  const mapped = routes.get(path.split('/').at(-1));
  if (mapped) return mapped + (anchor ? '#' + anchor : '');
  if (/^\.\.\/project\/(e2e|tests)\/[\w.-]+\.ts$/.test(path))
    return repo ? repo + '/blob/main/' + path.slice(3) : 'source.html';
  return href.startsWith(WEBSITE + '/') ? href.slice(WEBSITE.length + 1) : href;
}
async function article(id, repo) {
  const source = await readFile('../' + files[id], 'utf8');
  let body = source.replace(/^#[^#].*$/m, '');
  if (id === 'migrate' && !/^## Readwise/m.test(body)) {
    body = body.replace(
      /^## Other sources/m,
      `## Readwise

1. Export highlights as CSV from Readwise. Keep the header row, including **Highlight**, **Title**, **Author** and **Note**.
2. Choose the CSV in **Settings → Import & export**. Check the count, then search for a book title. Compare one passage and its note with the original file.

## Other sources`,
    );
  }
  return sanitize(marked.parse(body), {
    allowedTags: [
      'h2',
      'h3',
      'p',
      'strong',
      'em',
      'a',
      'ul',
      'ol',
      'li',
      'code',
      'pre',
      'blockquote',
      'br',
      'hr',
      'table',
      'thead',
      'tbody',
      'tr',
      'td',
      'th',
      'del',
    ],
    allowedAttributes: { a: ['href'] },
    allowedSchemes: ['https'],
    allowProtocolRelative: false,
    transformTags: {
      a: (_tag, attrs) => ({ tagName: 'a', attribs: { href: resolveLink(attrs.href || '', repo) } }),
    },
  });
}

export async function pages({ repo, license, links }) {
  const docs = {};
  for (const page in files) docs[page] = await article(page, repo);
  const sourceLink = repo ? `<a href="${repo}">Source on GitHub</a>` : 'the source archive';
  const confidential = repo
    ? `<a href="${repo}/security/advisories/new">Report privately on GitHub</a>`
    : 'Open the project on GitHub and choose <strong>Security → Report a vulnerability</strong>.';
  const setup = {
    Chrome:
      'Open <strong>chrome://extensions</strong>, enable Developer mode and choose <strong>Load unpacked</strong>. Select <code>.output/chrome-mv3</code>.',
    Edge: 'Open <strong>edge://extensions</strong>, enable Developer mode and load <code>.output/chrome-mv3</code> as an unpacked extension.',
    Opera:
      'Open <strong>opera://extensions</strong>, enable Developer mode and load <code>.output/chrome-mv3</code> as an unpacked extension.',
    Firefox:
      'Run <code>npm run build:firefox</code>. Open <strong>about:debugging</strong>, choose <strong>This Firefox → Load Temporary Add-on</strong> and select <code>.output/firefox-mv3/manifest.json</code>. Firefox removes temporary add-ons on restart.',
    Safari:
      'On a Mac with Xcode, run <code>npm run build:safari</code> and <code>npm run convert:safari</code>. Open the generated project in Xcode, select a signing team, build and run the app. Enable the extension in Safari settings. This is a development build.',
  };
  return {
    features: [
      'Features',
      `Save highlights, notes and memory images in ${name}. Import your reading history and connect your own study tools.`,
      `
    <h2>Highlights</h2><p>Select a passage and choose one of four colors. Choose Highlight + Sticky Note to type beside the article. Add tags and collections only when useful. Reopen the page to see your markings in context.</p>
    <div class="swatches" aria-label="Yellow, green, blue and pink" role="img"><i></i><i></i><i></i><i></i></div>
    <h2>Memory images</h2><p>Choose More marks → Stickers for a study cue. Add a pack from a ZIP or select PNG, JPEG or WebP files on your device. To save a thumbnail of an existing page image instead, Alt-click the image. Use Option on macOS.</p>
    <h2>Offline search</h2><p>Search quotes, notes, page titles and tags in the library. Your saved text stays available offline.</p>
    <h2>Import</h2><p>Bring over your <a href="migrate.html#diigo">Diigo</a> notes, <a href="migrate.html#raindrop-and-browser-bookmarks">Raindrop</a> folders, <a href="migrate.html#kindle">Kindle</a> clippings and <a href="migrate.html#readwise">Readwise</a> highlights.</p>
    <h2>Study tools</h2><p>Look up a word offline with an installed dictionary. Preview a card before sending it through local <a href="companion.html#anki">AnkiConnect</a> in the full desktop extension. The optional <a href="companion.html">local companion</a> connects MCP clients and <a href="companion.html#obsidian">Obsidian</a>.</p>`,
    ],
    migrate: [
      'Migrate',
      `Import Diigo bookmarks, Raindrop folders, Kindle clippings and Readwise highlights into ${name}.`,
      docs.migrate,
    ],
    privacy: [
      'Privacy',
      `What ${name} saves in your browser, what you choose to share, and how to remove your data.`,
      docs.privacy,
    ],
    docs: [
      'Docs',
      `Learn how to annotate pages, search offline and recover saved highlights in ${name}.`,
      docs.docs +
        `<h2>More guides</h2><p><a href="install.html">Browser setup</a> · <a href="storage.html">Local storage</a> · <a href="folder.html">Folder sync</a> · <a href="server.html">Server sync</a> · <a href="threat.html">Threat model</a></p>`,
    ],
    companion: [
      'Local companion',
      `Connect ${name} to MCP clients, Anki and Obsidian on your computer.`,
      docs.companion,
    ],
    classroom: [
      'Classroom',
      `Share a reading, turn in annotations and give feedback using encrypted classroom files.`,
      docs.classroom,
    ],
    threat: [
      'Threat model',
      `Understand the trust boundaries and limitations of encrypted sync in ${name}.`,
      docs.threat,
    ],
    storage: [
      'Local storage',
      `How ${name} stores, encrypts and upgrades annotations on this device.`,
      docs.storage,
    ],
    folder: [
      'Folder sync',
      `Sync your ${name} library through an encrypted folder without an account.`,
      docs.folder,
    ],
    server: [
      'Encrypted sync',
      `Set up and test a private sync service for your ${name} library.`,
      docs.server,
    ],
    install: [
      'Install',
      `Set up ${name} in Chrome, Firefox, Edge, Opera or Safari.`,
      `
    <p>${Object.keys(links).length ? 'Choose a browser below.' : 'Store listings are pending. To try a development build, start with the <a href="source.html">source code</a>.'}</p>
    ${browsers.map((browser) => `<h2>${browser}</h2><p>${links[browser] ? `<a class="primary" href="${links[browser]}">Install for ${browser}</a>` : `<a href="source.html">Build from source</a>. ${setup[browser]}`}</p>`).join('')}`,
    ],
    source: [
      'Source',
      `Build the ${name} browser extension and offline web library from source.`,
      `
    <p>${repo ? sourceLink : 'Start with ' + sourceLink + '.'} Use Node.js 24 and npm. From the repository root, run</p>
    <pre><code>cd project
npm ci
npm run build</code></pre>
    <h2>Browser extension</h2><p>Follow the <a href="install.html">instructions for your browser</a> to load the generated extension.</p>
    <h2>Web library</h2><p>Run <code>npm run build:pwa</code>. Serve <code>.output/pwa</code> on localhost or a trusted HTTPS origin. Each browser profile has its own library.</p>
    <h2>License</h2><p>Read the <a href="license.html">open source and commercial terms</a>.</p>`,
    ],
    help: [
      'Help',
      `Find setup instructions, ask questions and report a problem with ${name}.`,
      `
    <p>Start with <a href="docs.html">Docs</a> or the <a href="migrate.html">migration guide</a>.</p>
    <h2>Questions</h2><p>${repo ? `<a href="${repo}/discussions">Ask in Discussions</a>.` : 'Open Discussions in the project repository to ask a question.'} Leave personal details and private URLs out of public posts.</p>
    <h2>Problems</h2><p>Open <strong>Settings → About → Report</strong> and review the diagnostic summary. ${repo ? `<a href="${repo}/issues/new/choose">File an issue</a>.` : 'File an issue in the project repository.'} For sensitive problems, use <a href="security.html">private reporting</a>.</p>`,
    ],
    security: [
      'Security',
      `Report a vulnerability in ${name} privately and review the sync threat model.`,
      `
    <p>${confidential}</p><h2>What to include</h2><p>Describe the impact, affected version and steps to reproduce with synthetic data. Omit private URLs, cookies, session tokens, keys, share links and user exports. If private reporting is unavailable, ask for a private channel without posting details.</p>
    <h2>Data protection</h2><p>Read the <a href="privacy.html">privacy policy</a> and <a href="threat.html">sync threat model</a>.</p>`,
    ],
    license: [
      'License',
      `Read the open source terms for ${name} and request a separate commercial license.`,
      `
    <h2>Open source</h2><p>${name} is free and open source under the <a href="https://www.gnu.org/licenses/agpl-3.0.html">GNU Affero General Public License</a>, version 3 or later. See the <a href="source.html">source code</a> and the LICENSE file for the full terms.</p>
    <h2>Commercial license</h2><p>To sell or host a closed version, request a separate license from the owner. Describe the product, how you plan to distribute it and who will use it.</p>
    <p>${license ? `<a href="${license}">Request a commercial license</a>` : repo ? `<a href="${repo}/discussions">Ask for a licensing contact</a>. Keep confidential business details out of public discussions.` : 'Ask the project owner for a licensing contact through the project repository.'}</p>
    <h2>Fonts</h2><p><a href="Montserrat-OFL.txt">Montserrat</a> and <a href="Nunito-OFL.txt">Nunito</a> use the SIL Open Font License.</p>`,
    ],
  };
}

// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdir, writeFile, readFile, copyFile, rm } from 'node:fs/promises';
import { PRODUCT_NAME as name, PRODUCT_ID, WEBSITE } from '../lib/brand.ts';
import { pages, browsers, slug, escape } from './content.mjs';
import { feather } from './feather.mjs';
import { build } from 'esbuild';

const env = process.env;
const github = env.GITHUB_REPOSITORY || '';
if (github && !/^[\w-]+\/[\w.-]+$/.test(github)) throw Error('Invalid project identifier');
const repo = github ? 'https://github.com/' + github : '';
const [owner, project] = github.split('/');
const base = new URL(
  env.GARI_SITE_URL || (owner ? `https://${owner.toLowerCase()}.github.io/${project}/` : WEBSITE + '/'),
);
if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash)
  throw Error('A public HTTPS base URL is required');
if (!base.pathname.endsWith('/')) base.pathname += '/';
const absolute = (path) => escape(new URL(path, base).href);
function publicLink(value, domains) {
  if (!value) return '';
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || !domains.includes(url.hostname))
    throw Error('Invalid public link domain');
  return escape(url.href);
}
const stores = {
  Chrome: ['chromewebstore.google.com'],
  Firefox: ['addons.mozilla.org'],
  Edge: ['microsoftedge.microsoft.com'],
  Opera: ['addons.opera.com'],
  Safari: ['apps.apple.com'],
};
const links = {};
for (const browser of browsers) {
  const link = publicLink(env['GARI_' + browser.toUpperCase() + '_URL'], stores[browser]);
  if (link) links[browser] = link;
}
const coffee = publicLink(env.COFFEE_URL, [
  'buymeacoffee.com',
  'www.buymeacoffee.com',
  'ko-fi.com',
  'www.ko-fi.com',
]);
if (env.LICENSE_EMAIL && !/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(env.LICENSE_EMAIL))
  throw Error('Invalid licensing contact');
const license = env.LICENSE_EMAIL ? 'mailto:' + escape(env.LICENSE_EMAIL) : '';
const contents = await pages({ repo, license, links });
contents.try = [
  'Try a sample',
  'Highlight a sample passage, save a note and search your sample library without installing anything.',
  await readFile('sample.html', 'utf8'),
];
const nav = { features: 'Features', migrate: 'Migrate', docs: 'Docs', privacy: 'Privacy' };
const themes = ['Dark', 'Light', 'System'];
const foot = { license: 'License', help: 'Help', source: 'Source', security: 'Security' };
const list = (routes, current) =>
  Object.entries(routes)
    .map(([id, label]) => `<a href="${id}.html"${id === current ? ' aria-current="page"' : ''}>${label}</a>`)
    .join('');
const wordmark = `<a class="logo" href="index.html" aria-label="${name} home"><span aria-hidden="true"></span>${name}</a>`;
const home = `<section class="hero" aria-labelledby="title">
 <div class="intro"><div class="name-note">${name} (<span lang="kn">ಗರಿ</span>) · pronounced <span>guh-ri</span> · Kannada for feather</div><h1 id="title">Highlight<br>the web<em>.</em></h1>
 <p>Save passages and notes in ${name}.<br>Search them offline, without an account.</p>
 <div class="actions"><a href="try.html" class="primary">Try a sample</a><a href="install.html" data-install>All browsers</a></div></div>
 <img class="feather" width="528" height="490" src="feather.svg" alt="">
</section>
<section class="demo" aria-labelledby="demo-title">
 <div><h2 id="demo-title">From page <br>to library.</h2><p>Select a passage, add a note, then find it in your library.</p>
 <label class="pause"><input type="checkbox" autocomplete="off">Pause demo</label></div>
 <div class="screen"><img class="motion" src="demo.gif" width="${await gifDimension(6)}" height="${await gifDimension(8)}" alt="Selecting text, annotating it and opening the saved highlight in the library."><img class="still" loading="lazy" src="selection.png" alt="The highlight controls beside a selected passage."></div>
</section>
<section class="browser-list" aria-labelledby="browsers"><h2 id="browsers">Install</h2>
 <div>${browsers.map((browser) => `<a data-browser="${browser}" ${links[browser] ? 'data-store ' : ''}href="${links[browser] || 'install.html#' + slug(browser)}">${browser}</a>`).join('')}</div>
</section>`;

async function gifDimension(offset) {
  return (await readFile('../../docs/assets/demo.gif')).readUInt16LE(offset);
}
function layout(id, title, description, body) {
  const isHome = id === 'index';
  const url = absolute(isHome ? '' : id + '.html');
  const pageTitle = isHome ? name + ' · ' + title : title + ' · ' + name;
  let main = body;
  if (!isHome && id !== 'try') {
    const headings = [];
    body = body.replace(/<h2>(.*?)<\/h2>/g, (_, str) => {
      const label = str.replace(/<[^>]*>/g, '');
      const anchor = slug(label);
      headings.push(`<a href="#${anchor}">${label}</a>`);
      return `<h2 id="${anchor}">${str}</h2>`;
    });
    main = `<article><h1>${title}</h1><div class="reading">
   <nav class="outline" aria-label="On this page">${headings.join('')}</nav>
   <div class="copy">${body}</div></div></article>`;
  }
  return `<!doctype html>
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>${escape(pageTitle)}</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="${url}">
<meta property="og:url" content="${url}">
<meta property="og:type" content="website">
<meta property="og:title" content="${escape(pageTitle)}">
<meta property="og:description" content="${escape(description)}">
${['dark', 'light'].map((theme) => `<meta property="og:image" content="${absolute('og-' + theme + '.png')}"><meta property="og:image:alt" content="${name} in ${theme} mode">`).join('\n')}
<link rel="icon" href="icon.png" type="image/png">
<link rel="preload" href="Montserrat.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="Nunito.woff2" as="font" type="font/woff2" crossorigin>
<script src="client.js"></script>
<link rel="stylesheet" href="site.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header>${wordmark}
<nav aria-label="Main">${list(nav, id)}</nav>
<fieldset class="scheme"><legend>Theme</legend>${themes.map((theme) => `<label><input type="radio" name="theme" value="${slug(theme)}"${theme === 'Dark' ? ' checked' : ''}><span>${theme}</span></label>`).join('')}</fieldset>
</header>
<main id="main">${main}</main>
<footer>${wordmark}<nav aria-label="Resources">${list(foot, id)}${coffee ? `<a href="${coffee}" aria-label="☕ $4 for a coffee">☕ $4</a>` : ''}</nav></footer>
</body></html>`;
}
await rm('dist', { recursive: true, force: true });
await mkdir('dist/.well-known', { recursive: true });
await build({
  entryPoints: ['try.mjs'],
  outfile: 'dist/try.js',
  bundle: true,
  format: 'esm',
  minify: true,
  banner: { js: '// SPDX-License-Identifier: AGPL-3.0-or-later' },
});
const write = (file, data) => writeFile('dist/' + file, data);
const copy = (from, to = from.split('/').at(-1)) => copyFile(from, 'dist/' + to);
for (const file of ['Montserrat.woff2', 'Nunito.woff2', 'Montserrat-OFL.txt', 'Nunito-OFL.txt'])
  await copy('../public/fonts/' + file);
for (const file of ['og-dark.png', 'og-light.png', 'demo.gif', 'selection.png'])
  await copy('../../docs/assets/' + file);
for (const file of ['client.js', 'site.css', '../public/quill.svg', '../server/checksums.txt'])
  await copy(file);
await copy('../public/icon/64.png', 'icon.png');
await write('feather.svg', feather());
await write(
  'index.html',
  layout(
    'index',
    'Highlight the web',
    `Save highlights and notes on this device with ${name}, a free browser extension. Search your library offline without an account.`,
    home,
  ),
);
for (const [id, content] of Object.entries(contents)) await write(id + '.html', layout(id, ...content));
const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 300).toISOString().replace(/\.\d{3}Z$/, 'Z');
const security = `Contact: ${repo ? repo + '/security/advisories/new' : absolute('security.html')}
Expires: ${expires}
Preferred-Languages: en
Canonical: ${absolute('.well-known/security.txt')}
Policy: ${absolute('security.html')}
`;
await write('.well-known/security.txt', security);
await write('security.txt', security);
await write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${absolute('sitemap.xml')}\n`);
await write(
  'sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${['', ...Object.keys(contents).map((id) => id + '.html')].map((path) => `<url><loc>${absolute(path)}</loc></url>`).join('\n')}
</urlset>`,
);
await write('.nojekyll', '');
if (env.GARI_SITE_URL && base.hostname === new URL(WEBSITE).hostname)
  await write('CNAME', base.hostname + '\n');
console.log(`Built ${1 + Object.keys(contents).length} ${PRODUCT_ID} pages.`);

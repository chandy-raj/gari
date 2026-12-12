// SPDX-License-Identifier: AGPL-3.0-or-later
// This audit checks first-party source. It does not trace arbitrary dataflow,
// DNS resolution, third-party dependencies or OAuth redirects at runtime.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import ts from 'typescript';
const read = (file) => readFileSync(file, 'utf8');
const policy = read('../docs/privacy.md');
const words = policy.trim().split(/\s+/u).length;
assert.ok(words < 600, 'Privacy policy must stay below 600 words');
assert.match(
  read('site/content.mjs'),
  /privacy:\s*['"]\.\.\/docs\/privacy\.md['"]/,
  'Website must load the same privacy policy',
);

// A fixed host is accepted only in its reviewed files. Test references map
// the related flows, not a claim that each vendor or real login was tested.
const fixed = new Map();
function flow(phrase, evidence, hosts = '', files = '') {
  assert.ok(policy.includes(phrase), 'Missing disclosure: ' + phrase);
  for (const test of evidence.split(' ')) assert.ok(read(test).length > 100, 'Missing verification: ' + test);
  for (const host of hosts.split(' ').filter(Boolean)) {
    const uses = fixed.get(host) ?? new Set();
    for (const file of files.split(' ')) uses.add(file);
    fixed.set(host, uses);
  }
}
flow('restricted pilot', 'e2e/beta.spec.ts', 'example.org en.wikipedia.org', 'scripts/beta.mjs');
flow(
  'readwise.io',
  'tests/readwise.test.ts',
  'readwise.io',
  'lib/Readwise.tsx lib/readwise.ts lib/readwise-import.ts',
);
flow('Sticker packs', 'tests/memory.test.ts e2e/memory.spec.ts');
flow('api.github.com', 'tests/github-stars.test.ts', 'api.github.com', 'lib/Sources.tsx lib/github-stars.ts');
flow(
  'github.com',
  'e2e/privacy.spec.ts tests/github-stars.test.ts',
  'github.com',
  'lib/github-stars.ts lib/Maintenance.tsx lib/Settings.tsx site/build.mjs',
);
flow(
  'Google or your search provider',
  'e2e/menu.spec.ts',
  'www.google.com',
  'entrypoints/background.ts lib/Pdf.tsx',
);
flow(
  'Google, Bing and DuckDuckGo',
  'e2e/websearch.spec.ts',
  'www.google.com www.bing.com duckduckgo.com',
  'entrypoints/search.content.ts',
);
for (const host of ['twitter.com', 'bsky.app', 'mastodon.social', 'www.threads.net', 'www.linkedin.com'])
  flow(host.replace(/^www\./, ''), 'e2e/share.spec.ts', host, 'lib/share-data.ts');
flow(
  'book links',
  'tests/migration-kindle.test.ts tests/migration.test.ts',
  'read.amazon.com books.google.com',
  'lib/migration-books.ts lib/migration.ts',
);
flow('Source links', 'tests/memory.test.ts', 'lucide.dev', 'lib/MemoryEditor.tsx');
flow(
  'AnkiConnect',
  'e2e/study.spec.ts companion/test/companion.mjs',
  '127.0.0.1 ankiweb.net',
  'lib/study-anki.ts lib/study-editor.tsx companion/src/integrations.ts',
);
flow('local webhooks', 'e2e/companion-privacy.spec.ts', '127.0.0.1', 'companion/src/http.ts');
flow(
  'PocketBase server',
  'tests/sync.test.ts server/email.spec.ts',
  '127.0.0.1 localhost',
  'wxt.config.ts entrypoints/login.content.ts',
);
flow('website demo', 'site/checks.mjs', 'gari.book', 'lib/brand.ts');
flow('Source links', 'site/checks.mjs', 'www.gnu.org', 'site/content.mjs');
flow(
  'stores',
  'site/checks.mjs',
  'chromewebstore.google.com addons.mozilla.org microsoftedge.microsoft.com addons.opera.com apps.apple.com',
  'site/build.mjs',
);
flow(
  'buymeacoffee.com or ko-fi.com',
  'tests/support.test.ts',
  'buymeacoffee.com www.buymeacoffee.com ko-fi.com www.ko-fi.com',
  'site/build.mjs',
);
flow('watched addresses', 'tests/watch.test.ts tests/destinations.test.ts');
flow('Always private', 'tests/share-data.test.ts tests/watch.test.ts tests/sync.test.ts');
flow('App lock', 'e2e/companion-lock.spec.ts');
flow('Public lists', 'server/publishing.spec.ts');
flow('encrypted link', 'server/sharing.spec.ts');
flow('Folder sync', 'tests/folder-sync.test.ts');
flow('Dictionary lookups', 'e2e/study.spec.ts');
flow('classroom files', 'e2e/classroom.spec.ts');
flow('credential parameters', 'tests/privacy.test.ts');
flow('no analytics', 'e2e/privacy-bundle.spec.ts');
flow('backups', 'tests/backup.test.ts');
flow('revoke access', 'e2e/companion-privacy.spec.ts');
// These are identifiers, an example input and declared URL match patterns.
// They never give generic network calls a pass.
const passive = {
  'www.w3.org': [
    'public/quill.svg',
    'public/quill-light.svg',
    'entrypoints/annotation.content.ts',
    'lib/draw-marks.ts',
    'lib/migration-exports.ts',
    'lib/migration.ts',
  ],
  'www.sitemaps.org': ['site/build.mjs'],
  'sync.example.org': ['lib/Account.tsx'],
  'pdf.gari.invalid': ['lib/Pdf.tsx'],
  '*': ['scripts/everyday.mjs', 'wxt.config.ts', 'entrypoints/login.content.ts', 'entrypoints/annotation.content.ts'],
};
function host(file, name) {
  const normalized = name.toLowerCase();
  assert.ok(
    fixed.get(normalized)?.has(file) || passive[normalized]?.includes(file),
    'Undocumented host or new use in ' + file + ': ' + normalized,
  );
}
function literals(file, value) {
  for (const match of value.matchAll(/(?:https?|wss?):\/\/([^/\s?#<>'"`]+)/gi)) {
    const authority = match[1];
    assert.ok(!authority.includes('@') && !authority.includes('\\'), 'Untrusted authority in ' + file);
    if (authority === '*') {
      host(file, authority);
      continue;
    }
    const url = new URL(match[0]);
    assert.ok(
      !url.port || file === 'companion/src/integrations.ts' || file === 'lib/study-anki.ts',
      'Unreviewed port in ' + file,
    );
    host(file, url.hostname);
  }
  if (/^\/\/[a-z\d.-]+\.[a-z]{2,}(?:[:/?#]|$)/i.test(value)) host(file, new URL('https:' + value).hostname);
  if (
    file === 'site/build.mjs' &&
    /^(?:[a-z\d-]+\.)+[a-z]{2,}$/i.test(value) &&
    !/\.(html|js|css|png|woff2|txt|md|gif|svg|xml|json|mjs)$/i.test(value)
  )
    host(file, value);
}
// AST call inventory. An additional call is rejected even if a file already
// contacts the provider, or constructs a hostname from untrusted text.
const calls = {
  'lib/Capture.tsx': ['src:row.image'],
  'lib/MemoryEditor.tsx': ["src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml)", 'src:sticker.data'],
  'entrypoints/memory/main.ts': ['src:image.data'],
  'entrypoints/search.content.ts': ["src:browser.runtime.getURL('/matches.html')+'#'+token"],
  'entrypoints/sticky/frames.ts': ['src:src'],
  'lib/memory-margin.ts': ['src:url'],
  'entrypoints/sidebar/AnnotationRow.tsx': ['src:thumbnail'],
  'lib/Card.tsx': ['src:row.image'],
  'lib/MemoryCaption.tsx': ['src:image.data'],
  'lib/ShareReview.tsx': ['src:item.image'],
  'lib/study-editor.tsx': ['src:card.memory.data'],
  'lib/companion-client.ts': [
    "sendNativeMessage:'org.gari.companion'",
    'sendNativeMessage:host',
    'sendNativeMessage:host',
  ],
  'lib/readwise.ts': ["fetch:API+'v2/auth/'", 'fetch:API+path'],
  'lib/github-stars.ts': ["fetch:'https://api.github.com'+path"],
  'lib/link-checks.ts': ['probe:raw'],
  'lib/watch.ts': ['probe:url'],
  'lib/study-anki.ts': ['fetcher:endpoint'],
  'lib/syncTransport.ts': ['PocketBase:validateServer(server)'],
  'companion/src/integrations.ts': ['fetch:endpoint', 'fetch:endpoint'],
  'server/pb_public/share.js': ["fetch:'/api/collections/shares/records/'+id", 'src:item.image'],
  'lib/Share.tsx': ['open:message'],
  'lib/Pdf.tsx': ['fetch:url', "open:'https://www.google.com/search?q='+encodeURIComponent(selected)"],
  'lib/menu.ts': ['tabs:local', 'tabs:location', 'query:search', 'search:search'],
  'lib/native-panel.ts': ['tabs:panel'],
  'entrypoints/background.ts': [
    "tabs:'about:blank'",
    "navigate:{url}",
    'tabs:local',
    'tabs:local',
    "tabs:'https://www.google.com/search?q='+encodeURIComponent(message.text)",
  ],
  'entrypoints/popup/main.tsx': ['tabs:local'],
  'entrypoints/sidebar/main.ts': ['tabs:local'],
};
// Bare open() is a local helper or state setter in these modules.
const localOpen = new Set([
  'lib/Classroom.tsx',
  'lib/Pdf.tsx',
  'lib/QueryBar.tsx',
  'lib/Research.tsx',
  'entrypoints/popup/main.tsx',
  'server/pb_public/share.js',
]);
const bindings = {
  'lib/watch.ts': 1,
  'lib/link-checks.ts': 1,
  'lib/study-editor.tsx': 1,
};
const compact = (value) => value.replace(/\s+/g, '').replaceAll('"', "'");
function scan(file, source) {
  if (!/\.[mc]?[jt]sx?$/.test(file)) {
    literals(file, source);
    return;
  }
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  assert.ok(!tree.parseDiagnostics.length, 'Could not inspect ' + file);
  const seen = [];
  let aliases = 0;
  function visit(node) {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      literals(file, node.text);
      if (node.text === 'fetch') throw Error('Unreviewed indirect fetch reference in ' + file);
    }
    if (
      ts.isIdentifier(node) &&
      node.text === 'fetch' &&
      !ts.isTypeQueryNode(node.parent) &&
      !(ts.isCallExpression(node.parent) && node.parent.expression === node)
    )
      aliases++;
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const left = compact(node.left.getText(tree));
      if (/(?:\.src|\['src'\]|\.srcset|^(?:(?:document|window)\.)?location(?:\.href)?)$/.test(left))
        seen.push('src:' + compact(node.right.getText(tree)));
    }
    if (
      ts.isJsxAttribute(node) &&
      ['src', 'srcset'].includes(node.name.getText(tree).toLowerCase()) &&
      node.initializer &&
      ts.isJsxExpression(node.initializer)
    )
      seen.push('src:' + compact(node.initializer.expression?.getText(tree) ?? ''));
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const expr = node.expression;
      const callee = compact(expr.getText(tree));
      const name = ts.isPropertyAccessExpression(expr)
        ? expr.name.text
        : ts.isElementAccessExpression(expr)
          ? expr.argumentExpression.text
          : expr.text;
      const arg = node.arguments?.[0];
      const first = arg ? compact(arg.getText(tree)) : '';
      if (
        [
          'fetch',
          'probe',
          'fetcher',
          'PocketBase',
          'WebSocket',
          'WebTransport',
          'EventSource',
          'XMLHttpRequest',
          'sendBeacon',
          'importScripts',
          'RTCPeerConnection',
          'Worker',
          'SharedWorker',
          'sendNativeMessage',
        ].includes(name)
      )
        seen.push(name + ':' + first);
      if (name === 'setAttribute' && ['src', 'srcset', 'action', 'ping'].includes(arg?.text))
        seen.push('attribute:' + first);
      if (
        name === 'open' &&
        !(callee === 'open' && localOpen.has(file)) &&
        /^(?:(?:window|self|globalThis)\.)?open$/.test(callee)
      )
        seen.push('open:' + first);
      if (name === 'update' && callee.endsWith('.tabs.update')) {
        const change = compact(node.arguments.at(-1)?.getText(tree) || '');
        if (change !== '{active:true}') seen.push('navigate:' + change);
      }
      if (name === 'create' && callee.endsWith('.tabs.create')) {
        const target =
          arg && ts.isObjectLiteralExpression(arg)
            ? arg.properties.find((p) => p.name?.getText(tree) === 'url')
            : undefined;
        const url =
          target && ts.isPropertyAssignment(target) ? compact(target.initializer.getText(tree)) : undefined;
        seen.push(
          'tabs:' + (url?.startsWith("browser.runtime.getURL('/library.html')") ? 'local' : (url ?? 'panel')),
        );
      }
      if (callee === 'browser.search.query' || callee === 'firefox.search') seen.push(name + ':search');
      if (/^(?:window\.)?location\.(?:assign|replace)$|^\$http\.send$/.test(callee))
        seen.push(callee + ':' + first);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.equal(aliases, bindings[file] ?? 0, 'Unreviewed fetch binding in ' + file);
  assert.deepEqual(seen.sort(), [...(calls[file] ?? [])].sort(), 'Outbound call changed in ' + file);
}
const paths = [
  'site/build.mjs',
  'site/client.js',
  'site/try.mjs',
  'site/content.mjs',
  'site/sample.html',
  'site/site.css',
  'scripts/web.mjs',
  'scripts/beta.mjs',
  'scripts/everyday.mjs',
  'wxt.config.ts',
];
for (const root of ['lib', 'entrypoints', 'public', 'companion/src', 'server/pb_hooks', 'server/pb_public']) {
  for (const name of readdirSync(root, { recursive: true }))
    if (/\.(?:[mc]?[jt]sx?|css|html|svg)$/i.test(name)) paths.push(join(root, name).replaceAll('\\', '/'));
}
for (const file of Object.keys({ ...calls, ...bindings }))
  assert.ok(paths.includes(file), 'Missing reviewed transport ' + file);
for (const file of paths) scan(file, read(file));
const bad = [
  'const img=new Image();img.src=target',
  'location.href=remote',
  "frame.setAttribute('src',target)",
  "const ws='wss://unexpected.invalid/socket'",
  "const deceptive='https://example.org@unexpected.invalid/collect'",
  "fetch('https://undeclared.example/collect')",
  'fetch(input)',
  'const relay=fetch; relay(input)',
  "globalThis['fetch'](value)",
  'navigator.sendBeacon(address, secret)',
  'new WebSocket(destination)',
  'new EventSource(endpoint)',
  'new XMLHttpRequest()',
  'window.open(next)',
  'browser.tabs.create({url:next})',
  'browser.tabs.update(id,{url:next})',
  "const hidden='https:\\x2f\\x2fundeclared.example/path'",
  "const pixel='//undeclared.example/pixel'",
  "const elsewhere='https://readwise.io/path'",
];
for (const probe of bad) assert.throws(() => scan('lib/new-route.ts', probe));
assert.throws(() =>
  scan(
    'lib/readwise.ts',
    read('lib/readwise.ts').replace(
      'https://readwise.io/api/',
      'https://readwise.io@undocumented.invalid/api/',
    ),
  ),
);
assert.throws(() => scan('lib/readwise.ts', read('lib/readwise.ts') + '\nfetch(API+path);'));
assert.throws(() =>
  scan('lib/watch.ts', read('lib/watch.ts').replace('await probe(url,', 'await probe(anArbitraryTarget,')),
);
console.log(
  'Destination audit passed for ' +
    paths.length +
    ' sources, ' +
    fixed.size +
    ' named hosts, ' +
    words +
    ' policy words and ' +
    (bad.length + 3) +
    ' negative controls.',
);

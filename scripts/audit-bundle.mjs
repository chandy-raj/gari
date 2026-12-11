// SPDX-License-Identifier: AGPL-3.0-or-later
import { firefoxId } from '../lib/v1-compat.ts';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, sep, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { parse } from 'parse5';
import ts from 'typescript';
import assert from 'node:assert/strict';

// Scope is unpacked WebExtension/PWA assets and lockfile names. This does not
// attest signed archives, native companion executables, server binaries or the
// behavior of dependencies beyond the code and signatures examined below.
const targets = ['chrome-mv3', 'firefox-mv3', 'safari-mv3', 'pwa', 'private-beta'];
const tracker =
  /google-analytics\.com|googletagmanager\.com|segment\.(?:io|com)|sentry\.io|mixpanel\.com|amplitude\.com|hotjar\.com|posthog\.com|clarity\.ms|connect\.facebook\.net|doubleclick\.net|fullstory\.com|plausible\.io|cdn\.heap\.io|datadoghq\.com/i;
const sdk =
  /^(?:@(?:sentry|segment|amplitude|datadog|mixpanel|fullstory|hotjar|vercel\/analytics)(?:\/|$)|(?:react-)?(?:ga4?|google-analytics|gtag|gtagjs|posthog|mixpanel|hotjar|matomo|fullstory|logrocket|amplitude|clarity-js|heap-analytics|analytics-node|firebase\/analytics)(?:-|$)|@firebase\/analytics|@microsoft\/clarity)/i;
const checked = new Set();
const base = 'https://bundle.invalid/';
function local(path) {
  assert.equal(typeof path, 'string');
  assert.ok(
    path.trim() &&
      !/^(?:[a-z][\w+.-]*:|[\\/]{2})/i.test(path.trim()) &&
      new URL(path, base).origin === new URL(base).origin,
    'nonlocal executable path',
  );
}
function policy(raw, pilot = false, supplement = false) {
  assert.ok(typeof raw === 'string' && raw.trim(), 'Missing explicit extension or PWA policy');
  const directives = new Map();
  for (const part of raw
    .toLowerCase()
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)) {
    const [name, ...values] = part.split(/\s+/);
    assert.ok(!directives.has(name), 'duplicate CSP directive ' + name);
    directives.set(name, values);
  }
  for (const [name, expected] of [
    ['script-src', "'self'"],
    ['object-src', "'none'"],
    ['base-uri', "'none'"],
  ]) {
    // Additional extension meta policies intersect with the mandatory manifest policy.
    if (supplement && name !== 'script-src' && !directives.has(name)) continue;
    assert.deepEqual(directives.get(name), [expected], 'Missing or unsafe ' + name);
  }
  if (pilot) assert.deepEqual(directives.get('connect-src'), ["'none'"]);
  for (const name of ['script-src-elem', 'script-src-attr', 'worker-src', 'child-src']) {
    const values = directives.get(name);
    if (values)
      assert.ok(
        values.length === 1 && ["'none'", "'self'"].includes(values[0]),
        'Unsafe CSP override ' + name,
      );
  }
  assert.ok(
    !directives.has('report-uri') && !directives.has('report-to'),
    'Unexpected CSP reporting destination',
  );
}
function html(source, pwa) {
  let loaded = false,
    hasPolicy = false;
  function visit(node) {
    const tag = node.tagName;
    const attrs = Object.fromEntries((node.attrs || []).map((a) => [a.name, a.value]));
    if (tag === 'meta' && attrs['http-equiv']?.toLowerCase() === 'content-security-policy') {
      assert.equal(node.parentNode.tagName, 'head');
      assert.ok(!loaded, 'CSP came after executable resources');
      policy(attrs.content, false, !pwa);
      hasPolicy = true;
    }
    if (tag === 'script') {
      loaded = true;
      local(attrs.src);
      assert.ok(!node.childNodes.some((c) => c.value?.trim()), 'inline script');
    }
    if (tag === 'link' && (/\bmodulepreload\b/i.test(attrs.rel) || attrs.as === 'script')) {
      loaded = true;
      local(attrs.href);
    }
    assert.ok(!['base', 'object', 'embed'].includes(tag), 'unexpected executable markup');
    for (const [name, value] of Object.entries(attrs)) {
      assert.ok(
        !/^on[a-z]+$/i.test(name) && !/^\s*javascript:/i.test(value),
        'inline event or JavaScript URL',
      );
    }
    for (const child of node.childNodes ?? []) visit(child);
    if (node.content) visit(node.content);
  }
  visit(parse(source));
  if (pwa) assert.ok(hasPolicy, 'PWA must include an enforced CSP before script loading');
}
function javascript(file, source) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  assert.equal(ast.parseDiagnostics.length, 0, 'Unparseable script ' + file);
  const pdfWorker =
    /^pdf\.worker\.min-[\w-]+\.mjs$/.test(basename(file)) &&
    source === readFileSync('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'utf8');
  const pdf = /^pdf-[\w-]+\.js$/.test(basename(file)) && source.includes('GlobalWorkerOptions');
  function inspect(node) {
    if (ts.isIdentifier(node) && node.text === 'eval') throw Error('eval or indirect eval');
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier)
      local(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const callee = node.expression;
      const name = ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : ts.isElementAccessExpression(callee)
          ? callee.argumentExpression.text
          : callee.text;
      const args = node.arguments ?? [],
        first = args[0];
      assert.ok(name !== 'eval' && name !== 'Function', 'dynamic execution');
      if (['setTimeout', 'setInterval'].includes(name) && first && ts.isStringLiteralLike(first))
        throw Error('timer string execution');
      if (name === 'createElement' && first?.text?.toLowerCase() === 'script')
        throw Error('dynamic script element');
      if (
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        ['importScripts', 'Worker', 'SharedWorker'].includes(name)
      ) {
        // PDF.js has a dynamic fallback for its locally configured worker. Its
        // input is not statically proved. Runtime CSP separately limits workers.
        if (first && ts.isStringLiteralLike(first)) local(first.text);
        else if (
          name === 'Worker' &&
          first &&
          ts.isIdentifier(first) &&
          source.slice(node.getStart(ast) - 190, node.getStart(ast)).includes('global.IS_PAPA_WORKER=true;')
        ) {
        } // Papa Parse optional local Blob worker, disabled by CSP.
        else if (
          pdfWorker &&
          callee.kind === ts.SyntaxKind.ImportKeyword &&
          first?.getText(ast) === '`${WasmImage.#R}${this._noWasmFilename}`'
        ) {
        } // Locked PDF.js non-WASM decoder fallback.
        else if (!(
          pdf &&
          first &&
          ((callee.kind === ts.SyntaxKind.ImportKeyword && first.getText(ast) === 'this.workerSrc') ||
            (name === 'Worker' &&
              ts.isCallExpression(first) &&
              first.arguments.length === 1 &&
              ts.isIdentifier(first.arguments[0])))
        ))
          throw Error('unresolved executable load in ' + basename(file));
        if (name === 'importScripts') for (const arg of args.slice(1)) local(arg.text);
      }
    }
    ts.forEachChild(node, inspect);
  }
  inspect(ast);
}
function scan(file, source, pwa = false) {
  assert.doesNotMatch(source, tracker, 'tracking endpoint');
  assert.doesNotMatch(source, /<script[^>]+\bsrc\s*=\s*['"]?\s*(?:https?:)?\/\//i, 'remote script markup');
  if (/\.html?$/i.test(file)) html(source, pwa);
  if (/\.[cm]?js$/i.test(file)) {
    const key = basename(file) + createHash('sha256').update(source).digest('hex');
    if (!checked.has(key)) {
      javascript(file, source);
      checked.add(key);
    }
  }
}
function manifest(root, dir, data) {
  assert.equal(data.manifest_version, 3);
  policy(data.content_security_policy?.extension_pages, dir === 'private-beta');
  assert.ok(!data.sandbox && !data.content_security_policy.sandbox, 'Unexamined sandbox');
  if (dir === 'firefox-mv3') assert.equal(data.browser_specific_settings.gecko.id, firefoxId);
  const scripts = [...(data.background?.scripts ?? []), ...data.content_scripts.flatMap((s) => s.js ?? [])];
  if (data.background?.service_worker) scripts.push(data.background.service_worker);
  assert.ok(scripts.length);
  for (const script of scripts) {
    local(script);
    const path = resolve(root, script);
    assert.ok(
      path.startsWith(resolve(root) + sep) && statSync(path).isFile() && /\.[cm]?js$/i.test(script),
      'invalid manifest script',
    );
  }
}
// Exercise failure paths under the same Node process CI invokes.
const good = "script-src 'self'; object-src 'none'; base-uri 'none'";
const controls = [
  () => assert.doesNotMatch('@sentry/browser', sdk),
  () => assert.doesNotMatch('posthog-js', sdk),
  () => policy(undefined),
  () => policy(good + "; script-src 'unsafe-eval'"),
  () => policy(good + '; script-src-elem https:'),
  () => policy(good.replace("'self'", "'self' 'unsafe-inline'")),
  () => policy(good, true),
  () => html('<script src=//probe.invalid/s.js></script>', false),
  () => html('<script src="local.js"></script>', true),
  () => html('<img onerror="alert(1)">', false),
  ...[
    '(0,eval)("1")',
    'globalThis["eval"]("1")',
    'new Function("1")',
    'import("https://probe.invalid/m.js")',
    'new Worker("//probe.invalid/w.js")',
    'importScripts("local.js","https://probe.invalid/x")',
    'document.createElement("script")',
    '"https://cdn.segment.io"',
  ].map((code) => () => scan('control.js', code)),
];
for (const control of controls) assert.throws(control);
let packages = 0;
for (const path of ['package-lock.json', 'companion/package-lock.json', 'site/package-lock.json']) {
  const lock = JSON.parse(readFileSync(path, 'utf8'));
  assert.ok(Object.keys(lock.packages).length > 1);
  for (const [id, value] of Object.entries(lock.packages)) {
    if (!id) continue;
    assert.doesNotMatch(id.split('node_modules/').pop(), sdk);
    if (value.name) assert.doesNotMatch(value.name, sdk);
    if (value.resolved) assert.doesNotMatch(value.resolved, tracker);
    packages++;
  }
}
for (const dir of targets) {
  const root = join('.output', dir);
  let js = 0,
    documents = 0;
  for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
    assert.ok(!item.isSymbolicLink(), 'Unscanned symlink');
    if (!item.isFile() || !/\.(?:[cm]?js|css|html?|svg|json|webmanifest)$/i.test(item.name)) continue;
    const file = join(item.parentPath, item.name);
    if (/\.[cm]?js$/i.test(file)) js++;
    if (/\.html?$/i.test(file)) documents++;
    try {
      scan(file, readFileSync(file, 'utf8'), dir === 'pwa');
    } catch (error) {
      throw Error(file + ': ' + error.message, { cause: error });
    }
  }
  assert.ok(js && documents, 'No executable content found');
  if (dir !== 'pwa') manifest(root, dir, JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8')));
}
console.log(
  'Packaged content checks passed on ' +
    targets.length +
    ' builds. ' +
    packages +
    ' lockfile entries checked. ' +
    controls.length +
    ' negative controls passed.',
);

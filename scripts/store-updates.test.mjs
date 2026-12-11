// SPDX-License-Identifier: AGPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { gate, submit, verifyPackage } from './store-updates.mjs';

const tag = 'v1.2.3',
  sha = 'b'.repeat(40),
  zip = Buffer.from('fixture bytes');
const digest = 'sha256:' + createHash('sha256').update(zip).digest('hex');
const repository = 'example/gari';
const run = {
  path: '.github/workflows/check.yml',
  conclusion: 'success',
  event: 'push',
  head_repository: { full_name: repository },
  id: 20,
  run_attempt: 1,
  head_sha: sha,
};
const jobs = ['check', 'secrets', 'release'].map((name) => ({
  name,
  conclusion: 'success',
  started_at: '2026-01-01T00:00:01Z',
  completed_at: '2026-01-01T00:00:10Z',
}));
const release = {
  tag_name: tag,
  draft: false,
  prerelease: false,
  published_at: '2026-01-01T00:00:05Z',
  assets: ['chrome', 'firefox'].map((store) => ({
    name: 'gari-' + store + '-mv3.zip',
    digest,
    state: 'uploaded',
  })),
};
function fixture(overrides = {}) {
  return {
    run,
    repository,
    get: async (path) => {
      if (path === '/repos/example/gari/actions/runs/20/attempts/1/jobs?per_page=100') return { jobs };
      assert.equal(path, '/repos/example/gari/releases/latest');
      return release;
    },
    trustedTag: (name, commit) => name === tag && commit === sha,
    ...overrides,
  };
}

test('release must succeed in this repository on a verified default-branch commit', async () => {
  assert.deepEqual(await gate(fixture()), { tag, chrome: digest, firefox: digest });
  for (const change of [
    { event: 'pull_request' },
    { conclusion: 'failure' },
    { head_repository: { full_name: 'fork/gari' } },
    { path: '.github/workflows/other.yml' },
  ])
    assert.equal(await gate(fixture({ run: { ...run, ...change }, get: assert.fail })), null);
  for (const name of ['check', 'secrets', 'release']) {
    assert.equal(
      await gate(
        fixture({
          get: async () => ({
            jobs: jobs.map((j) => (j.name === name ? { ...j, conclusion: 'skipped' } : j)),
          }),
        }),
      ),
      null,
    );
  }
  await assert.rejects(gate(fixture({ trustedTag: () => false })));
  for (const change of [
    { tag_name: 'v1.2.3-beta' },
    { draft: true },
    { prerelease: true },
    { assets: [] },
    { published_at: '2025-01-01T00:00:00Z' },
  ])
    await assert.rejects(
      gate(
        fixture({
          get: async (path) => (path.endsWith('/latest') ? { ...release, ...change } : { jobs }),
        }),
      ),
    );
});

const manifest = { manifest_version: 3, version: '1.2.3', background: { service_worker: 'worker.js' } };
const firefox = {
  ...manifest,
  background: { scripts: ['worker.js'] },
  browser_specific_settings: { gecko: { id: 'example@test.invalid' } },
};
test('rejects changed archive bytes, wrong build or wrong release version', () => {
  verifyPackage('chrome', tag, digest, zip, manifest);
  verifyPackage('edge', tag, digest, zip, {
    ...manifest,
    browser_specific_settings: firefox.browser_specific_settings,
  });
  verifyPackage('firefox', tag, digest, zip, firefox);
  for (const args of [
    ['chrome', tag, digest, Buffer.alloc(1), manifest],
    ['edge', 'v1.2.4', digest, zip, manifest],
    ['firefox', tag, digest, zip, manifest],
    ['chrome', tag, digest, zip, firefox],
    ['chrome', tag, digest, zip, { ...manifest, version_name: '1.2.3 pilot' }],
  ])
    assert.throws(() => verifyPackage(...args));
});

const chrome = {
  CHROME_CLIENT_ID: 'client',
  CHROME_CLIENT_SECRET: 'fixture',
  CHROME_REFRESH_TOKEN: 'refresh',
  CHROME_EXTENSION_ID: 'a'.repeat(32),
  CHROME_PUBLISHER_ID: 'publisher',
};
const edge = { EDGE_PRODUCT_ID: 'product', EDGE_CLIENT_ID: 'client', EDGE_API_KEY: 'fixture' };
const amo = { AMO_ADDON_ID: 'example@test.invalid', AMO_API_KEY: 'issuer', AMO_API_SECRET: 'fixture' };
function mock(store, env, responses) {
  const calls = [];
  const request = async (url, options) => {
    assert.equal(options.redirect, 'error');
    calls.push({ url, ...options });
    const response = responses.shift();
    assert.ok(response, 'unexpected network request');
    return response instanceof Response ? response : Response.json(response);
  };
  return {
    calls,
    execute: () =>
      submit({
        store,
        env,
        tag,
        zip,
        source: Buffer.from('sources'),
        manifest: store === 'firefox' ? firefox : manifest,
        request,
        wait: async () => {},
      }),
  };
}
test('no store credentials means no network, partial or mismatched credentials fail closed', async () => {
  for (const store of ['chrome', 'firefox', 'edge'])
    assert.equal(await mock(store, {}, []).execute(), false);
  for (const [store, env] of [
    ['edge', { EDGE_API_KEY: 'fixture' }],
    ['firefox', { ...amo, AMO_ADDON_ID: 'another-id' }],
    ['chrome', { ...chrome, CHROME_PUBLISHER_ID: '../bad' }],
  ]) {
    const attempt = mock(store, env, []);
    await assert.rejects(attempt.execute());
    assert.equal(attempt.calls.length, 0);
  }
});
test('Chrome v2 uploads, polls asynchronous validation, then requests normal review', async () => {
  const { calls, execute } = mock('chrome', chrome, [
    { access_token: 'access' },
    { uploadState: 'IN_PROGRESS' },
    { lastAsyncUploadState: 'SUCCEEDED' },
    { state: 'PENDING_REVIEW' },
  ]);
  assert.equal(await execute(), true);
  const base = 'https://chromewebstore.googleapis.com',
    item = '/v2/publishers/publisher/items/' + chrome.CHROME_EXTENSION_ID;
  assert.deepEqual(
    calls.map((c) => [c.method, c.url]),
    [
      ['POST', 'https://oauth2.googleapis.com/token'],
      ['POST', base + '/upload' + item + ':upload'],
      ['GET', base + item + ':fetchStatus'],
      ['POST', base + item + ':publish'],
    ],
  );
  assert.equal(calls[0].body.get('grant_type'), 'refresh_token');
  assert.equal(calls[1].body, zip);
  assert.equal(calls[1].headers.Authorization, 'Bearer access');
  assert.deepEqual(JSON.parse(calls[3].body), { publishType: 'DEFAULT_PUBLISH' });
  const fail = mock('chrome', chrome, [{ access_token: 'access' }, { uploadState: 'FAILED' }]);
  await assert.rejects(fail.execute());
  assert.equal(fail.calls.length, 2);
});
test('Firefox signs a fresh JWT per request, validates upload and provides review source', async () => {
  const { calls, execute } = mock('firefox', amo, [
    { uuid: 'upload-id' },
    { processed: false },
    { processed: true, valid: true, channel: 'listed', submitted: false },
    { version: '1.2.3' },
  ]);
  await execute();
  const base = 'https://addons.mozilla.org/api/v5/addons/';
  assert.deepEqual(
    calls.map((c) => [c.method, c.url]),
    [
      ['POST', base + 'upload/'],
      ['GET', base + 'upload/upload-id/'],
      ['GET', base + 'upload/upload-id/'],
      ['POST', base + 'addon/example%40test.invalid/versions/'],
    ],
  );
  assert.equal(calls[0].body.get('channel'), 'listed');
  assert.equal(await calls[0].body.get('upload').text(), 'fixture bytes');
  assert.equal(calls[3].body.get('upload'), 'upload-id');
  assert.equal(await calls[3].body.get('source').text(), 'sources');
  const seen = new Set();
  for (const call of calls) {
    const [scheme, token] = call.headers.Authorization.split(' ');
    assert.equal(scheme, 'JWT');
    const [header, payload, signature] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url'));
    assert.equal(claims.iss, amo.AMO_API_KEY);
    assert.equal(claims.exp - claims.iat, 120);
    assert.equal(
      signature,
      createHmac('sha256', amo.AMO_API_SECRET)
        .update(header + '.' + payload)
        .digest('base64url'),
    );
    seen.add(claims.jti);
  }
  assert.equal(seen.size, calls.length);
  const fail = mock('firefox', amo, [{ uuid: 'id' }, { processed: true, valid: false }]);
  await assert.rejects(fail.execute());
  assert.equal(fail.calls.length, 2);
});
test('Edge v1.1 checks both operations and never follows a third-party Location', async () => {
  const accepted = (location) => new Response(null, { status: 202, headers: { location } });
  const base = 'https://api.addons.microsoftedge.microsoft.com/v1/products/product/submissions',
    draft = base + '/draft/package';
  const { calls, execute } = mock('edge', edge, [
    accepted('upload-id'),
    { status: 'InProgress' },
    { status: 'Succeeded' },
    accepted(base + '/operations/publish-id'),
    { status: 'Succeeded' },
  ]);
  await execute();
  assert.deepEqual(
    calls.map((c) => [c.method, c.url]),
    [
      ['POST', draft],
      ['GET', draft + '/operations/upload-id'],
      ['GET', draft + '/operations/upload-id'],
      ['POST', base],
      ['GET', base + '/operations/publish-id'],
    ],
  );
  for (const call of calls) {
    assert.equal(call.headers.Authorization, 'ApiKey fixture');
    assert.equal(call.headers['X-ClientID'], 'client');
  }
  const fail = mock('edge', edge, [accepted('https://host.invalid/operations/untrusted')]);
  await assert.rejects(fail.execute());
  assert.equal(fail.calls.length, 1);
});

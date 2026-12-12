// SPDX-License-Identifier: AGPL-3.0-or-later
// This workflow runs on the default branch. Never import code from a release artifact.
import { execFileSync } from 'node:child_process';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const tagPattern = /^v\d+\.\d+\.\d+(?:\.\d+)?$/;
const segment = /^[A-Za-z0-9_-]+$/;
const credentials = {
  chrome: [
    'CHROME_CLIENT_ID',
    'CHROME_CLIENT_SECRET',
    'CHROME_REFRESH_TOKEN',
    'CHROME_PUBLISHER_ID',
    'CHROME_EXTENSION_ID',
  ],
  firefox: ['AMO_API_KEY', 'AMO_API_SECRET', 'AMO_ADDON_ID'],
  edge: ['EDGE_PRODUCT_ID', 'EDGE_CLIENT_ID', 'EDGE_API_KEY'],
};
class SafeError extends Error {}
function check(ok, message) {
  if (!ok) throw new SafeError(message);
}

export async function gate({ run, repository, get, trustedTag }) {
  if (
    run.path !== '.github/workflows/check.yml' ||
    run.conclusion !== 'success' ||
    run.event !== 'push' ||
    run.head_repository?.full_name !== repository
  )
    return null;
  check(
    /^[\w.-]+\/[\w.-]+$/.test(repository) &&
      Number.isSafeInteger(run.id) &&
      Number.isSafeInteger(run.run_attempt) &&
      /^[a-f0-9]{40}$/.test(run.head_sha),
    'Invalid workflow identity',
  );
  const base = '/repos/' + repository;
  const { jobs } = await get(
    base + '/actions/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100',
  );
  for (const name of ['check', 'secrets', 'release']) {
    const matches = jobs.filter((job) => job.name === name);
    if (matches.length !== 1 || matches[0].conclusion !== 'success') return null;
  }
  const job = jobs.find((job) => job.name === 'release');
  const release = await get(base + '/releases/latest');
  const published = Date.parse(release.published_at);
  check(
    release.draft === false &&
      release.prerelease === false &&
      tagPattern.test(release.tag_name) &&
      published >= Date.parse(job.started_at) &&
      published <= Date.parse(job.completed_at) &&
      trustedTag(release.tag_name, run.head_sha),
    'Latest stable release does not match this run and trusted commit',
  );
  const result = { tag: release.tag_name };
  for (const target of ['chrome', 'firefox']) {
    const assets = release.assets.filter((asset) => asset.name === 'gari-' + target + '-mv3.zip');
    check(
      assets.length === 1 &&
        assets[0].state === 'uploaded' &&
        /^sha256:[0-9a-f]{64}$/.test(assets[0].digest),
      'Missing release package or SHA-256 digest',
    );
    result[target] = assets[0].digest;
  }
  return result;
}

function trustedTag(tag, sha) {
  const commit = execFileSync('git', ['rev-parse', '--verify', 'refs/tags/' + tag + '^{commit}'], {
    encoding: 'utf8',
  }).trim();
  if (commit !== sha) return false;
  execFileSync('git', ['merge-base', '--is-ancestor', sha, 'HEAD']);
  return true;
}

function verifyBytes(zip, digest) {
  check(
    'sha256:' + createHash('sha256').update(zip).digest('hex') === digest,
    'Package does not match the published release',
  );
}
export function verifyPackage(store, tag, digest, zip, manifest) {
  verifyBytes(zip, digest);
  check(
    tagPattern.test(tag) &&
      manifest.version === tag.slice(1) &&
      manifest.manifest_version === 3 &&
      !manifest.version_name,
    'Expected a stable MV3 manifest matching the version tag',
  );
  const gecko = manifest.browser_specific_settings?.gecko?.id;
  check(
    store === 'firefox'
      ? gecko && manifest.background?.scripts?.length && !manifest.background?.service_worker
      : Boolean(manifest.background?.service_worker),
    'Wrong browser package',
  );
}

async function response(request, url, options) {
  const res = await request(url, {
    method: 'GET',
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(90_000),
  });
  check(res.ok, 'API returned HTTP ' + res.status);
  return res;
}
async function poll(wait, step) {
  for (let i = 0; i < 60; i++) {
    await wait(5000);
    if (await step()) return;
  }
  throw new SafeError(
    'Operation still pending. Check the store dashboard before taking further action.',
  );
}

async function chromeUpload({ env, zip, tag, request, wait }) {
  check(
    segment.test(env.CHROME_PUBLISHER_ID) && /^[a-p]{32}$/.test(env.CHROME_EXTENSION_ID),
    'Invalid Chrome listing identifiers',
  );
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: env.CHROME_CLIENT_ID,
    client_secret: env.CHROME_CLIENT_SECRET,
    refresh_token: env.CHROME_REFRESH_TOKEN,
  });
  const token = await (
    await response(request, 'https://oauth2.googleapis.com/token', { method: 'POST', body })
  ).json();
  check(typeof token.access_token === 'string' && token.access_token.length > 0, 'Missing OAuth token');
  const headers = { Authorization: 'Bearer ' + token.access_token };
  const base = 'https://chromewebstore.googleapis.com';
  const item = '/v2/publishers/' + env.CHROME_PUBLISHER_ID + '/items/' + env.CHROME_EXTENSION_ID;
  const upload = await (
    await response(request, base + '/upload' + item + ':upload', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/zip' },
      body: zip,
    })
  ).json();
  check(
    (!upload.crxVersion || upload.crxVersion === tag.slice(1)) &&
      (!upload.itemId || upload.itemId === env.CHROME_EXTENSION_ID),
    'Chrome upload identity mismatch',
  );
  if (upload.uploadState === 'IN_PROGRESS') {
    await poll(wait, async () => {
      const status = await (await response(request, base + item + ':fetchStatus', { headers })).json();
      check(
        ['IN_PROGRESS', 'SUCCEEDED'].includes(status.lastAsyncUploadState),
        'Chrome validation failed',
      );
      return status.lastAsyncUploadState === 'SUCCEEDED';
    });
  } else check(upload.uploadState === 'SUCCEEDED', 'Chrome upload failed');
  const published = await (
    await response(request, base + item + ':publish', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ publishType: 'DEFAULT_PUBLISH' }),
    })
  ).json();
  check(
    ['PENDING_REVIEW', 'PUBLISHED', 'PUBLISHED_TO_TESTERS', 'STAGED'].includes(published.state),
    'Check the Chrome submission status',
  );
}

function jwt(env) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const claims = { iss: env.AMO_API_KEY, jti: randomUUID(), iat, exp: iat + 120 };
  const payload = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode(claims);
  return payload + '.' + createHmac('sha256', env.AMO_API_SECRET).update(payload).digest('base64url');
}
async function firefoxUpload({ env, zip, source, manifest, tag, request, wait }) {
  check(
    env.AMO_ADDON_ID === manifest.browser_specific_settings?.gecko?.id && source?.length,
    'Firefox listing mismatch or missing review source',
  );
  const base = 'https://addons.mozilla.org/api/v5/addons/';
  const json = async (path, body) =>
    (
      await response(request, base + path, {
        headers: { Authorization: 'JWT ' + jwt(env) },
        method: body ? 'POST' : 'GET',
        body,
      })
    ).json();
  const data = new FormData();
  data.set('channel', 'listed');
  data.set('upload', new Blob([zip], { type: 'application/x-xpinstall' }), 'gari.xpi');
  const { uuid } = await json('upload/', data);
  check(typeof uuid === 'string' && segment.test(uuid), 'Missing Firefox upload identifier');
  await poll(wait, async () => {
    const result = await json('upload/' + uuid + '/');
    if (result.processed === false) return false;
    check(
      result.processed === true &&
        result.valid === true &&
        result.submitted === false &&
        result.channel === 'listed',
      'Firefox validation failed',
    );
    return true;
  });
  const version = new FormData();
  version.set('upload', uuid);
  version.set('source', new Blob([source], { type: 'application/zip' }), 'source.zip');
  const submitted = await json('addon/' + encodeURIComponent(env.AMO_ADDON_ID) + '/versions/', version);
  check(submitted.version === tag.slice(1), 'Check the Firefox submission status');
}

async function edgeUpload({ env, zip, tag, request, wait }) {
  check(segment.test(env.EDGE_PRODUCT_ID), 'Invalid Edge product identifier');
  const headers = { Authorization: 'ApiKey ' + env.EDGE_API_KEY, 'X-ClientID': env.EDGE_CLIENT_ID };
  const base =
    'https://api.addons.microsoftedge.microsoft.com/v1/products/' + env.EDGE_PRODUCT_ID + '/submissions';
  async function operation(url, body, type) {
    const res = await response(request, url, {
      method: 'POST',
      body,
      headers: { ...headers, 'Content-Type': type },
    });
    const location = res.headers.get('location') || '';
    const prefix = url + '/operations/';
    const id = location.startsWith(prefix) ? location.slice(prefix.length) : location;
    check(res.status === 202 && segment.test(id), 'Invalid Edge operation identifier');
    await poll(wait, async () => {
      const result = await (await response(request, prefix + id, { headers })).json();
      check(['InProgress', 'Succeeded'].includes(result.status), 'Edge operation failed');
      return result.status === 'Succeeded';
    });
  }
  await operation(base + '/draft/package', zip, 'application/zip');
  await operation(base, JSON.stringify({ notes: 'Gari ' + tag }), 'application/json');
}

function configured(store, env) {
  check(Object.hasOwn(credentials, store), 'Unknown store');
  const names = credentials[store];
  const count = names.filter((name) => env[name]?.trim()).length;
  if (!count) return false;
  check(count === names.length, 'Incomplete store credential set');
  return true;
}

export async function submit({ store, env, wait = sleep, ...options }) {
  if (!configured(store, env)) return false;
  const upload = { chrome: chromeUpload, firefox: firefoxUpload, edge: edgeUpload }[store];
  await upload({ ...options, env, wait });
  return true;
}

async function main(action, env) {
  check(
    env.GITHUB_ACTIONS === 'true' &&
      env.GITHUB_EVENT_NAME === 'workflow_run' &&
      env.GITHUB_RUN_ATTEMPT === '1',
    'Only an initial GitHub workflow_run may submit updates',
  );
  const { workflow_run: run } = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  if (action === 'gate') {
    const result = await gate({
      run,
      repository: env.GITHUB_REPOSITORY,
      trustedTag,
      get: async (path) =>
        (
          await response(fetch, 'https://api.github.com' + path, {
            headers: {
              Authorization: 'Bearer ' + env.GITHUB_TOKEN,
              Accept: 'application/vnd.github+json',
            },
          })
        ).json(),
    });
    if (!result) return console.log('No successful tagged release in this run.');
    for (const [key, value] of Object.entries(result))
      appendFileSync(env.GITHUB_OUTPUT, key + '=' + value + '\n');
    return;
  }
  const tag = env.VERSION_TAG;
  check(
    run.conclusion === 'success' &&
      run.event === 'push' &&
      run.head_repository.full_name === env.GITHUB_REPOSITORY &&
      run.path === '.github/workflows/check.yml' &&
      tagPattern.test(tag) &&
      trustedTag(tag, run.head_sha),
    'Untrusted release',
  );
  if (!configured(action, env)) return console.log('No credentials for this store. Skipping.');
  const target = action === 'firefox' ? 'firefox' : 'chrome';
  const file = 'packages/gari-' + target + '-mv3.zip';
  const zip = readFileSync(file);
  verifyBytes(zip, env.PACKAGE_DIGEST);
  const manifest = JSON.parse(
    execFileSync('unzip', ['-p', file, 'manifest.json'], { encoding: 'utf8', maxBuffer: 256 * 1024 }),
  );
  verifyPackage(action, tag, env.PACKAGE_DIGEST, zip, manifest);
  const source =
    action === 'firefox'
      ? execFileSync(
          'git',
          [
            '-C',
            '..',
            'archive',
            '--format=zip',
            run.head_sha,
            '--',
            'project/package.json',
            'project/package-lock.json',
            'project/tsconfig.json',
            'project/wxt.config.ts',
            'project/lib',
            'project/entrypoints',
            'project/public',
            'LICENSE',
            'README.md',
          ],
          { maxBuffer: 128 * 1024 * 1024 },
        )
      : undefined;
  await submit({ store: action, env, tag, zip, source, manifest, request: fetch });
  console.log('Update submitted. Confirm review and distribution status in the store dashboard.');
}

if (import.meta.main)
  main(process.argv[2], process.env).catch((error) => {
    // Vendor responses may contain tokens or identifying details.
    console.error(
      error instanceof SafeError
        ? error.message
        : 'Store workflow failed. Check release provenance, credentials and vendor dashboard.',
    );
    process.exitCode = 1;
  });

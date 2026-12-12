// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const source = '.output/chrome-mv3';
const target = '.output/everyday';
const manifest = JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8'));
const annotation = manifest.content_scripts.filter((entry) =>
  entry.js.includes('content-scripts/annotation.js'),
);
assert.equal(annotation.length, 1);
assert.deepEqual([...annotation[0].matches].sort(), ['http://*/*', 'https://*/*']);
assert.equal(manifest.side_panel.default_path, 'sidebar.html');
assert.equal(manifest.action.default_popup, undefined);
manifest.name = 'Gari · Everyday';
manifest.version_name = manifest.version + ' · Everyday pilot';
manifest.description = 'Private highlights, notes and bookmarks on web pages. Saved in this browser profile.';
manifest.permissions = ['storage', 'activeTab', 'sidePanel', 'contextMenus', 'alarms'];
manifest.incognito = 'not_allowed';
manifest.content_scripts = annotation;
for (const key of [
  'optional_host_permissions',
  'host_permissions',
  'optional_permissions',
  'browser_specific_settings',
  'externally_connectable',
])
  delete manifest[key];
manifest.content_security_policy = {
  extension_pages:
    "script-src 'self'; object-src 'none'; connect-src 'none'; img-src 'self' data: blob:; font-src 'self'; base-uri 'none'; form-action 'none'",
};
rmSync(target, { recursive: true, force: true });
cpSync(source, target, {
  recursive: true,
  filter: (file) => !file.endsWith('.map') && !/\/content-scripts\/(login|search)\.(css|js)$/.test(file),
});
writeFileSync(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Local Chrome pilot ready in ' + target);

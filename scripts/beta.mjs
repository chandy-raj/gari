// SPDX-License-Identifier: AGPL-3.0-or-later
import { cpSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
const target = ".output/private-beta";
rmSync(target, { recursive: true, force: true });
cpSync(".output/chrome-mv3", target, { recursive: true });
const file = join(target, "manifest.json");
const manifest = JSON.parse(readFileSync(file, "utf8"));
manifest.name += " · Private beta";
manifest.version_name = manifest.version + " pilot";
manifest.permissions = ["storage", "sidePanel", "contextMenus"];
delete manifest.browser_specific_settings;
delete manifest.optional_host_permissions;
const origins = ["https://example.org/*", "https://en.wikipedia.org/*"];
manifest.content_scripts = manifest.content_scripts.filter((script) =>
  script.js.some((file) => file.endsWith("/annotation.js")),
);
for (const script of manifest.content_scripts) script.matches = origins;
for (const resource of manifest.web_accessible_resources)
  resource.matches = origins;
manifest.content_security_policy = {
  extension_pages:
    "script-src 'self'; object-src 'none'; connect-src 'none'; img-src 'self' data: blob:; font-src 'self'; base-uri 'none'; form-action 'none'",
};
writeFileSync(file, JSON.stringify(manifest, null, 2));

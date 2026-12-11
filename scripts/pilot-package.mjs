// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
const folder = mkdtempSync(resolve(".output/pilot-"));
const manifest = JSON.parse(
  readFileSync(".output/private-beta/manifest.json", "utf8"),
);
if (
  manifest.permissions.join() !== "storage,sidePanel,contextMenus" ||
  !manifest.version_name.endsWith("pilot")
)
  throw Error("Expected restricted pilot build");
cpSync("beta", folder, { recursive: true });
cpSync(".output/private-beta", folder + "/extension", { recursive: true });
const destination = folder + ".zip";
execFileSync("zip", ["-qr", destination, "."], { cwd: folder });
const hash = createHash("sha256")
  .update(readFileSync(destination))
  .digest("hex");
cpSync(destination, ".output/Gari-Chrome-pilot.zip");
writeFileSync(
  ".output/Gari-Chrome-pilot.zip.sha256",
  hash + "  Gari-Chrome-pilot.zip\n",
);

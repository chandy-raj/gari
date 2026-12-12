// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const criteria = JSON.parse(readFileSync("../docs/criteria.json", "utf8"));
const required=Object.entries({D:50,L:31,P:21}).flatMap(([prefix,n])=>Array.from({length:n},(_,i)=>prefix+'-'+String(i+1).padStart(2,'0')));
const ids=criteria.map(row=>row[0].trim());
if(ids.length!==required.length||required.some(id=>!ids.includes(id)))throw Error('Acceptance criteria are incomplete.');
const rows = [
  "# Gari acceptance tests",
  "",
  "Only completed acceptance tests count. Partial and unrun workflows remain pending.",
  "",
  "| ID | Feature | Acceptance | Status | Test |",
  "|---|---|---|---|---|",
];
const tests = [];
function visit(suite, prefix = "e2e/") {
  for (const spec of suite.specs || [])
    tests.push({ ...spec, file: prefix + spec.file });
  for (const child of suite.suites || []) visit(child, prefix);
}
if (existsSync("test-results.json"))
  visit(JSON.parse(readFileSync("test-results.json", "utf8")));
if (existsSync("server/test-results/sync.json"))
  visit(
    JSON.parse(readFileSync("server/test-results/sync.json", "utf8")),
    "server/",
  );
let passed = 0;
for (const [key, feature, acceptance] of criteria) {
  const id = key.trim();
  const mapped = tests.filter((spec) =>
    spec.title.match(/\b[DLP]-\d{2}\b/g)?.includes(id),
  );
  const specs = mapped.filter((spec) => /^[DLP]-/.test(spec.title) && !spec.title.includes("supplemental case"));
  // V2 moves sharing into Library. Preserve the original from-page condition as pending.
  const ok =
    id !== "D-39" && specs.length && !mapped.some(spec=>spec.title.startsWith("Partial ")) &&
    mapped.every(
      (spec) =>
        spec.ok && spec.tests.length>0 &&
        spec.tests.every(
          (test) =>
            test.status === "expected" &&
            test.results.at(-1)?.status === "passed",
        ),
    );
  const status = ok ? "✅" : mapped.some((spec) => !spec.ok) ? "❌" : id === "D-39" ? "⏳ V2 replaces page sharing with Library preview" : "⏳";
  if (ok) passed++;
  rows.push(
    "|" +
      [
        key,
        feature,
        acceptance,
        status,
        [...new Set(mapped.map((spec) => spec.file))].join(", ") || "—",
      ].join("|") +
      "|",
  );
}
rows.splice(2,0,passed+" of "+criteria.length+" requirements verified.","");
writeFileSync("../docs/PARITY.md", rows.join("\n") + "\n");
if (
  process.argv.includes("--release") &&
  (passed !== 102 || criteria.length !== 102 || new Set(criteria.map(row=>row[0].trim())).size!==102)
)
  throw Error("Release blocked. " + passed + "/102 verified.");

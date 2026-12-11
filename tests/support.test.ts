// SPDX-License-Identifier: AGPL-3.0-or-later
import "fake-indexeddb/auto";
import { it, expect } from "vitest";
import { db } from "../lib/db";
import { supportUrl, recordHighlight, claimSupportLine } from "../lib/support";

it("only accepts a configured HTTPS support profile", () => {
  for (const input of [
    undefined,
    "",
    "http://ko-fi.com/example",
    "https://ko-fi.com.evil.example/u",
    "https://name@ko-fi.com/test",
    "https://buymeacoffee.com/",
  ])
    expect(supportUrl(input)).toBeUndefined();
  expect(supportUrl("https://ko-fi.com/example")).toBe(
    "https://ko-fi.com/example",
  );
  expect(supportUrl("https://www.buymeacoffee.com/example")).toBe(
    "https://www.buymeacoffee.com/example",
  );
});
it("offers one support line after fifty saved highlights across competing sidebars", async () => {
  await db.support.clear();
  await Promise.all(Array.from({ length: 49 }, () => recordHighlight()));
  expect(await claimSupportLine()).toBe(false);
  await recordHighlight();
  expect(
    (await Promise.all([claimSupportLine(), claimSupportLine()])).filter(
      Boolean,
    ),
  ).toHaveLength(1);
  await recordHighlight();
  expect(await claimSupportLine()).toBe(false);
  expect(await db.support.count()).toBe(1);
});

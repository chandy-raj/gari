// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import {panelFor,pick} from './v2-navigation';
import { test, expect, chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

test("unpacked pilot ZIP follows the tester handout without disclosing saves", async ({
  browserName,
}, info) => {
  expect(browserName).toBe("chromium");
  const dir = mkdtempSync(join(tmpdir(), "gari-pilot-"));
  const archive = ".output/Gari-Chrome-pilot.zip";
  const hash = createHash("sha256").update(readFileSync(archive)).digest("hex");
  expect(readFileSync(archive + ".sha256", "utf8")).toBe(
    hash + "  Gari-Chrome-pilot.zip\n",
  );
  execFileSync("unzip", ["-q", archive, "-d", dir]);
  const folder = join(dir, "extension");
  const manifest = JSON.parse(
    readFileSync(join(folder, "manifest.json"), "utf8"),
  );
  expect(manifest.permissions).toEqual(['storage','sidePanel','contextMenus']);
  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.optional_host_permissions).toBeUndefined();
  expect(manifest.content_scripts).toHaveLength(1);
  expect(manifest.content_scripts[0].matches).toEqual([
    "https://example.org/*",
    "https://en.wikipedia.org/*",
  ]);
  const context = await chromium.launchPersistentContext("", {
    headless: true,
    channel: "chromium",
    args: [
      "--disable-extensions-except=" + folder,
      "--load-extension=" + folder,
    ],
  });
  try {
    const requests: string[] = [];
    await context.route(/^https?:/, (route) => {
      const url = route.request().url();
      requests.push(url);
      const title = url.includes("wikipedia") ? "Moss" : "Example Domain";
      return route.fulfill({
        contentType: "text/html",
        body:
          '<!doctype html><html lang="en"><title>' +
          title +
          "</title><h1>" +
          title +
          "</h1><p>This domain is for use in documentation examples without needing permission.</p></html>",
      });
    });
    const page = await context.newPage();
    await page.goto("https://example.org/");
    await page.locator("[data-gari]").waitFor({ state: "attached" });
    await page.locator("p").selectText();
    await page.getByRole("button", {name:'Highlight + Sticky Note', exact: true }).click();
    const frame = (await panelFor(page));
    await frame.getByRole("textbox", { name: "Note" }).fill("Blue notebook");
    await frame.locator('.row-actions').getByRole('button',{name:'Tags',exact:true}).click();
 await pick(frame.getByRole('combobox',{name:'Tags' }),"research");
    await expect(frame.locator("aside output")).toHaveText("Saved");
    await page.reload();
    await expect
      .poll(() => page.evaluate(() => CSS.highlights.get("gari-ochre")?.size))
      .toBe(1);
    await page.goto("https://en.wikipedia.org/wiki/Moss");
    await page.locator("[data-gari]").waitFor({ state: "attached" });
    await page.keyboard.press("Alt+l");
    await expect(page.getByText("Added to Later")).toBeVisible();
    const panel = await panelFor(page);
    const opening = context.waitForEvent("page");
    await panel.getByRole("button", { name: "Library", exact: true }).click();
    const library = await opening;
    await library.getByRole("button", { name:'Read later', exact: true }).click();
    await expect(library.getByRole("article")).toContainText("Moss");
    await context.setOffline(true);
    await library.reload();
    await library.getByRole("searchbox").fill("notebook");
    const item = library.getByRole("article");
    await expect(item).toContainText("Blue notebook");
    await expect(item).toContainText("research");
    await cardAction(item, 'Open offline copy');
    await expect(library.locator(".snapshot mark")).toContainText(
      "documentation examples",
    );
    await context.setOffline(false);
    await page.goto("https://example.com/private");
    await expect(page.locator("[data-gari]")).toHaveCount(0);
    await page.goto(pathToFileURL(join(dir, "feedback.html")).href);
    await page
      .getByLabel("Where did you get stuck?", { exact: false })
      .fill("Sample response");
    // Exercise the manual fallback without changing the system clipboard.
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", { value: undefined }),
    );
    await page.getByRole("button", { name: "Copy feedback" }).click();
    await expect(page.getByLabel("Feedback to copy")).toHaveValue(
      /Sample response/,
    );
    await page.screenshot({ path: info.outputPath("pilot-feedback.png") });
    expect(requests).toEqual([
      "https://example.org/",
      "https://example.org/",
      "https://en.wikipedia.org/wiki/Moss",
      "https://example.com/private",
    ]);
  } finally {
    await context.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

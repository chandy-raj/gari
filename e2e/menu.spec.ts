// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardAction } from './card-actions';
import {panelFor,pick} from './v2-navigation';
import type { Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { test, expect } from "./fixture";

async function popupFor(article: Page) {
  const context = article.context();
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  await article.bringToFront();
  const root = await context.browser()!.newBrowserCDPSession();
  const { targetInfos } = await root.send("Target.getTargets", {
    filter: [{ type: "tab" }],
  });
  const target = targetInfos.find((tab) => tab.url === article.url());
  if (!target) throw new Error("Missing article tab.");
  await root.send("Extensions.triggerAction", {
    id: new URL(worker.url()).hostname,
    targetId: target.targetId,
  });
  await root.detach();
  const id = await worker.evaluate(async () => {
    const api = (
      globalThis as unknown as { chrome: typeof import("wxt/browser").browser }
    ).chrome;
    return (await api.tabs.query({ active: true, currentWindow: true }))[0]!.id;
  });
  const popup = await context.newPage();
  await popup.goto(new URL("/popup.html?tab=" + id, worker.url()).href);
  return popup;
}

test("D-19 popup lists page notes and scrolls an offscreen highlight into view", async ({
  article,
}, info) => {
  const target = article.locator("p").last();
  await target.evaluate((node) => (node.style.marginTop = "2200px"));
  await target.scrollIntoViewIfNeeded();
  await target.selectText();
  await article.getByRole("button", {name:'Highlight + Sticky Note' }).click();
  const panel = (await panelFor(article));
  await panel
    .getByRole("textbox", { name: "Note" })
    .fill("Magnify the specimen");
  await expect(panel.locator("aside output")).toHaveText("Saved");
  await panel.getByRole("button", { name: "Back to page" }).click();
  await article.evaluate(() => scrollTo(0, 0));
  await expect(target).not.toBeInViewport();
  const popup = await popupFor(article);
  await expect(popup.getByText("Magnify the specimen")).toBeVisible();
  const destination = popup.getByRole("button", { name: /Under a hand lens/ });
  await expect(destination).toBeVisible();
  await expect
    .poll(async () =>
      (
        await new AxeBuilder({ page: popup }).setLegacyMode().analyze()
      ).violations.map((v) => v.id),
    )
    .toEqual([]);
  for (const colorScheme of ["light", "dark"] as const) {
    await popup.emulateMedia({ colorScheme });
    await popup.locator("main").screenshot({
      path: info.outputPath("popup-" + colorScheme + ".png"),
      animations: "disabled",
    });
  }
  await destination.click();
  await expect(target).toBeInViewport();
  await expect((await panelFor(article)).getByRole("textbox", { name: "Note" })).toHaveValue(
    "Magnify the specimen",
  );
});

for (const mode of ["popup", "shortcut"]) {
  test(
    "Partial D-01 bookmark from " +
      mode +
      " keeps title, description and exact tags",
    async ({ article, library }) => {
      if (mode === "popup") {
        const popup = await popupFor(article);
        await popup
          .locator("summary")
          .filter({ hasText: /^Page$/ })
          .click();
        await popup.getByRole("button", { name: "Save page" }).click();
        await expect(popup.getByRole("status")).toHaveText("Saved");
      } else await article.keyboard.press("Alt+b");
      const panel = (await panelFor(article));
      await panel.locator('.row-actions').getByRole('button',{name:'Edit details',exact:true}).click();
      await panel.getByLabel("title", { exact: true }).fill("Field guide");
      await panel
        .getByLabel("description", { exact: true })
        .fill("Forest floor observations");
      await panel.locator('.row-actions').getByRole('button',{name:'Tags',exact:true}).click();
      await pick(panel.getByRole("combobox", { name:"Tags",exact: true }),"Ecology, Plants");
      await expect(panel.locator("aside output")).toHaveText("Saved");
      await library.reload();
      await library.getByRole("button", { name:'All saves', exact: true }).click();
      const card = library.locator("article");
      await expect(card).toHaveCount(1);
      for (const value of [
        "Field guide",
        "Forest floor observations",
        "#Ecology",
        "#Plants",
      ])
        await expect(card).toContainText(value);
    },
  );
  test(
    "Partial D-04 read later from " +
      mode +
      " keeps an offline copy until marked read",
    async ({ article, library }) => {
      if (mode === "popup") {
        const popup = await popupFor(article);
        await popup
          .locator("summary")
          .filter({ hasText: /^Page$/ })
          .click();
        await popup.getByRole("button", { name: "Read later" }).click();
        await expect(popup.getByRole("status")).toHaveText("Saved");
      } else await article.keyboard.press("Alt+l");
      await expect(article.getByText("Added to Later")).toBeVisible();
      await library.reload();
      await library.getByRole("button", { name:'Read later', exact: true }).click();
      await cardAction(library.getByRole('article'), 'Open offline copy');
      await expect(library.locator(".snapshot")).toContainText(
        "Even in deep shade",
      );
      await cardAction(library.getByRole('article'), 'Mark read');
      await expect(library.locator("article")).toHaveCount(0);
    },
  );
}

test("Partial D-31 native selection context registers both searches without leaking a right-click to the web", async ({
  article,
  extension,
}) => {
  const observed: string[] = [];
  article.on("request", (request) => observed.push(request.url()));
  await article.locator("p").first().selectText();
  await article
    .locator("p")
    .first()
    .click({ button: "right", position: { x: 20, y: 10 } });
  await expect
    .poll(() => article.evaluate(() => document.getSelection()?.toString()))
    .toContain("moss");
  const worker = extension.serviceWorkers()[0]!;
  // An empty update verifies that the live browser registry contains each ID.
  // OS menu selection remains a separate manual test.
  await worker.evaluate(async () => {
    const api = (
      globalThis as unknown as { chrome: typeof import("wxt/browser").browser }
    ).chrome;
    for (const id of [
      "gari",
      "bookmark",
      "sidebar",
      "pdf",
      "capture",
      "later",
      "sticky-page",
      "search",
      "web",
      "highlight",
      "note",
      "anki", "google","dictionary","mark","mark-Box","theme","theme-System",
      "ochre",
      "moss",
      "fjord",
      "clay",
      "link",
      "linkLater",
      "image",
      "edit",
      "change",
      "remove",
    ]) {
      await api.contextMenus.update(id, {});
    }
  });
  await article.keyboard.press("Escape");
  expect(observed.filter((url) => url.startsWith("https:"))).toEqual([]);
  expect(
    extension.pages().filter((page) => page.url().includes("?q=")),
  ).toHaveLength(0);
});

test("popup search keeps sensitive queries local and shows missing results explicitly", async ({
  article,
}) => {
  const popup = await popupFor(article);
  const requests: string[] = [];
  popup.on("request", (request) => requests.push(request.url()));
  await popup.getByRole("searchbox").fill("private note 94282");
  await expect(popup.getByText("No matches")).toBeVisible();
  expect(requests.filter((url) => /^https?:/.test(url))).toEqual([]);
  expect(popup.url()).not.toContain("private");
});
